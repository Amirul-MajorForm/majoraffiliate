import type { Affiliate, Prisma } from '@prisma/client';
import { prisma } from './db';
import { checkLimits, LimitError, profileInput, runActor, type ApifyItem } from './apify';
import { engagementRate } from './metrics';
import { normalizeHandle, profileUrl } from './tiktok';
import { config } from './config';

export type ProfilePost = {
  videoId: string;
  url: string;
  caption: string | null;
  postedAt: Date | null;
  coverUrl: string | null;
  durationSec: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  isPinned: boolean;
  isAd: boolean;
};

export type ProfileData = {
  tiktokId: string | null;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  followers: number | null;
  following: number | null;
  likesTotal: number | null;
  videoCount: number | null;
  privateAccount: boolean;
  posts: ProfilePost[];
};

export type LookupResult =
  | { ok: true; data: ProfileData }
  | { ok: false; reason: 'not_found' | 'failed' | 'limit' | 'disabled'; error: string };

/** Turn actor items for one profile into ProfileData. Exported for tests. */
export function profileFromItems(requested: string, items: ApifyItem[]): ProfileData | null {
  const videos = items.filter((i) => i.id && !i.error);
  const meta = videos[0]?.authorMeta ?? items.find((i) => i.authorMeta)?.authorMeta;
  if (!meta) return null;
  const handle = normalizeHandle(meta.name) ?? normalizeHandle(requested);
  if (!handle) return null;
  return {
    tiktokId: meta.id ? String(meta.id) : null,
    handle,
    displayName: meta.nickName ?? null,
    avatarUrl: meta.avatar ?? meta.originalAvatarUrl ?? null,
    bio: meta.signature ?? null,
    followers: num(meta.fans),
    following: num(meta.following),
    likesTotal: num(meta.heart),
    videoCount: num(meta.video),
    privateAccount: !!meta.privateAccount,
    posts: videos.map((v) => ({
      videoId: String(v.id),
      url: v.webVideoUrl ?? `https://www.tiktok.com/@${handle}/video/${v.id}`,
      caption: v.text ?? null,
      postedAt: v.createTimeISO ? new Date(v.createTimeISO) : null,
      coverUrl: v.videoMeta?.coverUrl ?? v.videoMeta?.originalCoverUrl ?? null,
      durationSec: num(v.videoMeta?.duration),
      views: num(v.playCount),
      likes: num(v.diggCount),
      comments: num(v.commentCount),
      shares: num(v.shareCount),
      saves: num(v.collectCount),
      isPinned: !!v.isPinned,
      isAd: !!(v.isAd || v.isSponsored),
    })),
  };
}

function latestActivity(prev: Date | null, posts: ProfilePost[]): Date | null {
  const times = posts.map((p) => p.postedAt?.getTime() ?? 0).filter(Boolean);
  if (prev) times.push(prev.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Short-lived cache so "preview" then "save" only runs the actor once.
const previewCache = new Map<string, { at: number; result: LookupResult }>();
const PREVIEW_TTL = 15 * 60e3;

/** Runs the actor for one profile. Records a RefreshJob so limits and spend are tracked. */
export async function lookupProfile(handleOrId: string, opts: { trigger: string; userId?: string; affiliateId?: string; useCache?: boolean }): Promise<LookupResult> {
  const key = handleOrId.toLowerCase();
  if (opts.useCache) {
    const hit = previewCache.get(key);
    if (hit && Date.now() - hit.at < PREVIEW_TTL) return hit.result;
  }
  if (!config.apifyToken) return { ok: false, reason: 'disabled', error: 'TikTok lookups are off: no Apify token is set.' };
  try {
    await checkLimits();
  } catch (e) {
    if (e instanceof LimitError) return { ok: false, reason: 'limit', error: e.message };
    throw e;
  }
  const job = await prisma.refreshJob.create({
    data: { kind: 'PROFILE', status: 'RUNNING', trigger: opts.trigger, affiliateId: opts.affiliateId, requestedBy: opts.userId, usedActor: true, startedAt: new Date() },
  });
  let result: LookupResult;
  try {
    const items = await runActor(profileInput(handleOrId));
    const data = profileFromItems(handleOrId, items);
    result = data ? { ok: true, data } : { ok: false, reason: 'not_found', error: items.find((i) => i.error)?.error ?? 'No TikTok account found for that handle.' };
  } catch (e) {
    result = { ok: false, reason: 'failed', error: e instanceof Error ? e.message : 'Lookup failed.' };
  }
  await prisma.refreshJob.update({
    where: { id: job.id },
    data: { status: result.ok ? 'DONE' : 'FAILED', error: result.ok ? null : result.error, finishedAt: new Date() },
  });
  previewCache.set(key, { at: Date.now(), result });
  if (result.ok) previewCache.set(result.data.handle, { at: Date.now(), result });
  return result;
}

export function clearPreviewCache() {
  previewCache.clear();
}

/** Find an affiliate by current or past handle. */
export async function findByHandle(handle: string) {
  const h = normalizeHandle(handle);
  if (!h) return null;
  const direct = await prisma.affiliate.findUnique({ where: { handle: h } });
  if (direct) return direct;
  const past = await prisma.affiliateHandle.findUnique({ where: { handle: h }, include: { affiliate: true } });
  return past?.affiliate ?? null;
}

async function recordHandle(tx: Prisma.TransactionClient, affiliateId: string, handle: string) {
  await tx.affiliateHandle.upsert({
    where: { handle },
    update: { lastSeenAt: new Date(), affiliateId },
    create: { affiliateId, handle },
  });
}

/** Apply a successful lookup to an affiliate: profile fields, handle change, feed, snapshot, engagement. */
export async function applyProfile(affiliateId: string, data: ProfileData): Promise<Affiliate> {
  // Same TikTok account already stored under another record (e.g. added twice under two handles): merge.
  if (data.tiktokId) {
    const other = await prisma.affiliate.findUnique({ where: { tiktokId: data.tiktokId } });
    if (other && other.id !== affiliateId) {
      const keep = other.createdAt <= (await prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } })).createdAt ? other.id : affiliateId;
      const drop = keep === other.id ? affiliateId : other.id;
      await mergeAffiliates(keep, drop);
      affiliateId = keep;
    }
  }
  const er = engagementRate(data.followers, data.posts);
  const now = new Date();
  const current = await prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
  return prisma.$transaction(async (tx) => {
    if (data.handle !== current.handle) {
      const clash = await tx.affiliate.findUnique({ where: { handle: data.handle } });
      if (clash && clash.id !== affiliateId) {
        // Someone else holds this handle in our records: they must have changed handle. Park the old record's handle.
        await tx.affiliate.update({ where: { id: clash.id }, data: { handle: `${clash.handle}.old-${clash.id.slice(-6)}`, enrichmentStatus: 'NEEDS_REFRESH' } });
      }
      await recordHandle(tx, affiliateId, current.handle);
    }
    await recordHandle(tx, affiliateId, data.handle);
    const keepManual = new Set(current.manualFields);
    const updated = await tx.affiliate.update({
      where: { id: affiliateId },
      data: {
        tiktokId: data.tiktokId ?? current.tiktokId,
        handle: data.handle,
        displayName: keepManual.has('displayName') ? current.displayName : data.displayName ?? current.displayName,
        avatarUrl: data.avatarUrl ?? current.avatarUrl,
        bio: data.bio,
        followers: data.followers,
        following: data.following,
        likesTotal: data.likesTotal == null ? null : BigInt(Math.round(data.likesTotal)),
        videoCount: data.videoCount,
        engagementRate: er.rate,
        engagementSample: er.sample,
        avgViews: er.avgViews,
        enrichmentStatus: 'OK',
        lastActivityAt: latestActivity(current.lastActivityAt, data.posts),
        lastRefreshedAt: now,
        lastRefreshError: null,
        nextRefreshAt: config.refreshIntervalDays > 0 ? new Date(now.getTime() + config.refreshIntervalDays * 864e5) : null,
      },
    });
    for (const p of data.posts) {
      const row = {
        url: p.url,
        caption: p.caption,
        postedAt: p.postedAt,
        coverUrl: p.coverUrl,
        durationSec: p.durationSec,
        views: p.views == null ? null : BigInt(Math.round(p.views)),
        likes: p.likes,
        comments: p.comments,
        shares: p.shares,
        saves: p.saves,
        isPinned: p.isPinned,
        isAd: p.isAd,
        fetchedAt: now,
      };
      await tx.publicPost.upsert({
        where: { affiliateId_videoId: { affiliateId, videoId: p.videoId } },
        update: row,
        create: { affiliateId, videoId: p.videoId, ...row },
      });
    }
    // Keep a capped feed: the newest 36 posts
    const old = await tx.publicPost.findMany({ where: { affiliateId }, orderBy: { postedAt: 'desc' }, skip: 36, select: { id: true } });
    if (old.length) await tx.publicPost.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    await tx.profileSnapshot.create({
      data: {
        affiliateId,
        followers: data.followers,
        likesTotal: data.likesTotal == null ? null : BigInt(Math.round(data.likesTotal)),
        videoCount: data.videoCount,
        engagementRate: er.rate,
        engagementSample: er.sample,
        avgViews: er.avgViews,
      },
    });
    return updated;
  });
}

export async function markLookupFailed(affiliateId: string, reason: LookupResult & { ok: false }) {
  // Hitting a lookup cap, or having no token, is not the creator's fault: leave them due so they
  // are picked up as soon as lookups can run again, instead of pushing them back.
  if (reason.reason === 'limit' || reason.reason === 'disabled') return;
  const notFound = reason.reason === 'not_found';
  await prisma.affiliate.update({
    where: { id: affiliateId },
    data: {
      enrichmentStatus: notFound ? 'NOT_FOUND' : 'NEEDS_REFRESH',
      lastRefreshError: reason.error,
      // A passing TikTok or Apify problem is retried the same day; an unknown account waits two days.
      nextRefreshAt: config.refreshIntervalDays > 0 ? new Date(Date.now() + (notFound ? 2 * 864e5 : 6 * 3600e3)) : null,
    },
  });
}

/** Statuses that mean "this profile still needs a lookup". */
export const NEEDS_LOOKUP = ['PENDING', 'NEEDS_REFRESH', 'FAILED'] as const;

/**
 * Put every profile that still needs a lookup at the front of the queue. The scheduler then works
 * through them within the hourly and monthly caps. Blacklisted and not-found accounts are left alone.
 */
export async function queueAllNeedingRefresh(now = new Date()) {
  const r = await prisma.affiliate.updateMany({
    where: { isBlacklisted: false, enrichmentStatus: { in: [...NEEDS_LOOKUP] } },
    data: { nextRefreshAt: now },
  });
  return r.count;
}

/** Refresh one affiliate now (used by manual refresh and the scheduler). */
export async function refreshAffiliate(affiliateId: string, trigger: string, userId?: string) {
  const a = await prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
  let r = await lookupProfile(a.handle, { trigger, userId, affiliateId });
  if (!r.ok && r.reason === 'not_found' && a.tiktokId) r = await lookupProfile(a.tiktokId, { trigger, userId, affiliateId });
  if (r.ok) return { ok: true as const, affiliate: await applyProfile(affiliateId, r.data) };
  await markLookupFailed(affiliateId, r);
  return { ok: false as const, error: r.error, reason: r.reason };
}

/**
 * Create an affiliate once. Returns the existing record when the handle (current or past)
 * or the TikTok account ID is already known, so a handle change never creates a second person.
 */
export async function createAffiliate(input: {
  handle: string;
  data?: ProfileData | null;
  userId?: string;
  source?: string;
  canLivestream?: boolean | null;
  canVideo?: boolean | null;
  notes?: string | null;
}): Promise<{ affiliate: Affiliate; created: boolean; handleChangedFrom?: string }> {
  const handle = normalizeHandle(input.data?.handle ?? input.handle);
  if (!handle) throw new Error('Invalid handle');
  if (input.data?.tiktokId) {
    const byId = await prisma.affiliate.findUnique({ where: { tiktokId: input.data.tiktokId } });
    if (byId) {
      const from = byId.handle !== handle ? byId.handle : undefined;
      const affiliate = await applyProfile(byId.id, input.data);
      return { affiliate, created: false, handleChangedFrom: from };
    }
  }
  const existing = (await findByHandle(handle)) ?? (await findByHandle(input.handle));
  if (existing) {
    if (input.data) return { affiliate: await applyProfile(existing.id, input.data), created: false };
    return { affiliate: existing, created: false };
  }
  const affiliate = await prisma.$transaction(async (tx) => {
    const a = await tx.affiliate.create({
      data: {
        handle,
        displayName: input.data?.displayName ?? null,
        canLivestream: input.canLivestream ?? null,
        canVideo: input.canVideo ?? null,
        notes: input.notes ?? null,
        source: input.source ?? 'manual',
        createdById: input.userId,
        enrichmentStatus: input.data ? 'PENDING' : 'NEEDS_REFRESH',
        nextRefreshAt: input.data ? null : new Date(),
      },
    });
    await tx.affiliateHandle.create({ data: { affiliateId: a.id, handle } });
    return a;
  });
  if (input.data) return { affiliate: await applyProfile(affiliate.id, input.data), created: true };
  return { affiliate, created: true };
}

/** Move everything from `dropId` onto `keepId`, then delete `dropId`. */
export async function mergeAffiliates(keepId: string, dropId: string) {
  if (keepId === dropId) return;
  await prisma.$transaction(async (tx) => {
    const drop = await tx.affiliate.findUniqueOrThrow({ where: { id: dropId }, include: { engagements: true } });
    for (const e of drop.engagements) {
      const clash = await tx.engagement.findUnique({ where: { campaignId_affiliateId: { campaignId: e.campaignId, affiliateId: keepId } } });
      if (clash) {
        await tx.trackedVideo.updateMany({ where: { engagementId: e.id }, data: { engagementId: clash.id } });
        await tx.formResponse.updateMany({ where: { engagementId: e.id }, data: { engagementId: clash.id } });
        // Keep what the client was shown and said, unless the kept profile has its own.
        if (e.clientSharedAt && !clash.clientSharedAt) {
          await tx.engagement.update({ where: { id: clash.id }, data: { clientSharedAt: e.clientSharedAt, clientDecision: e.clientDecision, clientDecidedAt: e.clientDecidedAt, clientDecidedVia: e.clientDecidedVia, clientNote: e.clientNote } });
        }
        await tx.engagement.delete({ where: { id: e.id } });
      } else {
        await tx.engagement.update({ where: { id: e.id }, data: { affiliateId: keepId } });
      }
    }
    await tx.trackedVideo.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    await tx.recruitmentRecord.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    await tx.formResponse.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    await tx.restrictedContact.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    await tx.blacklistEvent.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    await tx.affiliateHandle.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    await tx.publicPost.deleteMany({ where: { affiliateId: dropId } });
    await tx.profileSnapshot.updateMany({ where: { affiliateId: dropId }, data: { affiliateId: keepId } });
    const keep = await tx.affiliate.findUniqueOrThrow({ where: { id: keepId } });
    await tx.affiliate.delete({ where: { id: dropId } });
    await tx.affiliate.update({
      where: { id: keepId },
      data: {
        tiktokId: keep.tiktokId ?? drop.tiktokId,
        notes: [keep.notes, drop.notes].filter(Boolean).join('\n\n') || null,
        talentFee: keep.talentFee ?? drop.talentFee,
        gmv: keep.gmv ?? drop.gmv,
        canLivestream: keep.canLivestream ?? drop.canLivestream,
        canVideo: keep.canVideo ?? drop.canVideo,
        isBlacklisted: keep.isBlacklisted || drop.isBlacklisted,
        blacklistReason: keep.blacklistReason ?? drop.blacklistReason,
        blacklistedAt: keep.blacklistedAt ?? drop.blacklistedAt,
        blacklistedBy: keep.blacklistedBy ?? drop.blacklistedBy,
      },
    });
    await tx.auditLog.create({ data: { action: 'merge', entity: 'affiliate', entityId: keepId, detail: { mergedFrom: dropId, handle: drop.handle } } });
  });
}

export function profileLink(handle: string) {
  return profileUrl(handle);
}
