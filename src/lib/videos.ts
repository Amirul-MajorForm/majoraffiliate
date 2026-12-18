import type { Prisma, TrackedVideo } from '@prisma/client';
import { prisma } from './db';
import { canonicalVideoUrl, normalizedUrlKey, parseVideoLink, splitLinks, type VideoLink } from './tiktok';
import { oembed, resolveShortLink } from './resolve';

export type LinkCheck = {
  input: string;
  outcome: 'add' | 'duplicate_in_paste' | 'already_tracked' | 'other_author' | 'invalid' | 'unresolved';
  videoId: string | null;
  canonicalUrl: string | null;
  authorHandle: string | null;
  message: string;
  existingId?: string;
  existingWhere?: string;
};

type Resolver = (url: string) => Promise<VideoLink>;

/** Parse, resolve and deduplicate pasted links. No writes. */
export async function checkLinks(
  text: string,
  opts: { affiliateHandle?: string | null; resolver?: Resolver; resolve?: boolean } = {},
): Promise<LinkCheck[]> {
  const resolver = opts.resolver ?? resolveShortLink;
  // Lines with no link in them are reported too, so nothing pasted disappears silently.
  const tokens: (string | { junk: string })[] = String(text ?? '')
    .split(/\r?\n/)
    .flatMap<string | { junk: string }>((line) => {
      const links = splitLinks(line);
      return links.length ? links : line.trim() ? [{ junk: line.trim().slice(0, 200) }] : [];
    });
  const seen = new Set<string>();
  const out: LinkCheck[] = [];
  for (const token of tokens) {
    if (typeof token !== 'string') {
      out.push({ input: token.junk, outcome: 'invalid', videoId: null, canonicalUrl: null, authorHandle: null, message: 'Not a TikTok video link.' });
      continue;
    }
    const input = token;
    let parsed = parseVideoLink(input);
    if (parsed.kind === 'short' && opts.resolve !== false) parsed = await resolver(parsed.url).then((r) => (r.kind === 'short' ? r : { ...r, url: input }));
    if (parsed.kind === 'invalid') {
      out.push({ input, outcome: 'invalid', videoId: null, canonicalUrl: null, authorHandle: null, message: parsed.error });
      continue;
    }
    const key = parsed.kind === 'video' ? `v:${parsed.videoId}` : `u:${normalizedUrlKey(parsed.url)}`;
    const base = {
      input,
      videoId: parsed.kind === 'video' ? parsed.videoId : null,
      canonicalUrl: parsed.kind === 'video' ? parsed.canonicalUrl : null,
      authorHandle: parsed.kind === 'video' ? parsed.handle : null,
    };
    if (seen.has(key)) {
      out.push({ ...base, outcome: 'duplicate_in_paste', message: 'Same video as an earlier line.' });
      continue;
    }
    seen.add(key);
    const existing = await findVideo(key, input);
    if (existing) {
      const where = existing.campaign ? `${existing.campaign.client.name} · ${existing.campaign.name}` : 'an affiliate profile';
      out.push({ ...base, outcome: 'already_tracked', existingId: existing.id, existingWhere: where, message: `Already tracked in ${where}.` });
      continue;
    }
    if (parsed.kind === 'short') {
      out.push({ ...base, outcome: 'unresolved', message: 'Short link not opened yet. It will be saved and checked later.' });
      continue;
    }
    if (opts.affiliateHandle && parsed.handle && parsed.handle !== opts.affiliateHandle) {
      out.push({ ...base, outcome: 'other_author', message: `Posted by @${parsed.handle}, not @${opts.affiliateHandle}.` });
      continue;
    }
    out.push({ ...base, outcome: 'add', message: parsed.handle ? `Video by @${parsed.handle}` : 'Video link' });
  }
  return out;
}

export async function findVideo(dedupeKey: string, rawUrl?: string) {
  const include = { campaign: { include: { client: true } } } as const;
  const byKey = await prisma.trackedVideo.findUnique({ where: { dedupeKey }, include });
  if (byKey) return byKey;
  if (rawUrl) {
    const byUrl = await prisma.trackedVideo.findFirst({ where: { sourceUrls: { has: rawUrl.trim() } }, include });
    if (byUrl) return byUrl;
  }
  return null;
}

/**
 * Save checked links. Keeps the URL even when TikTok gives no cover or player.
 * When affiliateId and campaignId are both set, the engagement is created or moved to "Content posted".
 */
export async function saveLinks(
  checks: LinkCheck[],
  target: { affiliateId?: string | null; campaignId?: string | null; userId?: string; includeOtherAuthor?: boolean },
  tx: Prisma.TransactionClient = prisma,
): Promise<TrackedVideo[]> {
  const engagementFor = new Map<string, string>();
  async function engagement(affiliateId: string, campaignId: string) {
    const k = `${affiliateId}|${campaignId}`;
    if (engagementFor.has(k)) return engagementFor.get(k)!;
    const e = await tx.engagement.upsert({
      where: { campaignId_affiliateId: { campaignId, affiliateId } },
      update: {},
      create: { campaignId, affiliateId, status: 'CONTENT_POSTED', postedAt: new Date(), createdById: target.userId },
    });
    if (!['CONTENT_POSTED', 'DECLINED', 'DROPPED'].includes(e.status)) {
      await tx.engagement.update({ where: { id: e.id }, data: { status: 'CONTENT_POSTED', postedAt: e.postedAt ?? new Date() } });
    }
    engagementFor.set(k, e.id);
    return e.id;
  }
  async function byHandle(handle: string | null): Promise<string | null> {
    if (!handle) return null;
    const a = await tx.affiliate.findUnique({ where: { handle }, select: { id: true } });
    if (a) return a.id;
    const h = await tx.affiliateHandle.findUnique({ where: { handle }, select: { affiliateId: true } });
    return h?.affiliateId ?? null;
  }
  const saved: TrackedVideo[] = [];
  const touched = new Set<string>();
  for (const c of checks) {
    const ok = c.outcome === 'add' || c.outcome === 'unresolved' || (c.outcome === 'other_author' && target.includeOtherAuthor);
    if (!ok) continue;
    // Without a chosen affiliate, the handle in the link decides who made it.
    // A video by someone else stays unlinked from the chosen affiliate.
    const affiliateId = c.outcome === 'other_author' ? await byHandle(c.authorHandle) : target.affiliateId ?? (await byHandle(c.authorHandle));
    const engagementId = affiliateId && target.campaignId ? await engagement(affiliateId, target.campaignId) : null;
    const dedupeKey = c.videoId ? `v:${c.videoId}` : `u:${normalizedUrlKey(c.input)}`;
    const v = await tx.trackedVideo.upsert({
      where: { dedupeKey },
      update: { sourceUrls: { push: c.input } },
      create: {
        dedupeKey,
        videoId: c.videoId,
        url: c.input,
        sourceUrls: [c.input],
        canonicalUrl: c.canonicalUrl,
        authorHandle: c.authorHandle,
        state: 'PENDING',
        affiliateId,
        campaignId: target.campaignId ?? null,
        engagementId,
        addedById: target.userId,
      },
    });
    if (affiliateId) touched.add(affiliateId);
    saved.push(v);
  }
  for (const id of touched) await tx.affiliate.update({ where: { id }, data: { lastActivityAt: new Date() } });
  return saved;
}

/** Fetch cover, caption and availability from TikTok oEmbed (free). Resolves pending short links first. */
export async function enrichVideo(id: string, resolver: Resolver = resolveShortLink) {
  let v = await prisma.trackedVideo.findUniqueOrThrow({ where: { id } });
  if (!v.videoId) {
    const parsed = parseVideoLink(v.url);
    const r = parsed.kind === 'short' ? await resolver(parsed.url) : parsed;
    if (r.kind === 'invalid') {
      const transient = /reach TikTok/i.test(r.error);
      return prisma.trackedVideo.update({ where: { id }, data: { state: transient ? 'PENDING' : 'INVALID', error: r.error, lastCheckedAt: new Date() } });
    }
    if (r.kind === 'video') {
      const clash = await prisma.trackedVideo.findUnique({ where: { dedupeKey: `v:${r.videoId}` } });
      if (clash && clash.id !== id) {
        // The short link turned out to be a video we already track: fold this one into it.
        await prisma.trackedVideo.update({ where: { id: clash.id }, data: { sourceUrls: { push: v.sourceUrls } } });
        await prisma.trackedVideo.delete({ where: { id } });
        return clash;
      }
      v = await prisma.trackedVideo.update({
        where: { id },
        data: { videoId: r.videoId, dedupeKey: `v:${r.videoId}`, canonicalUrl: r.canonicalUrl, authorHandle: r.handle ?? v.authorHandle },
      });
      await linkByHandle(v.id);
    }
  }
  if (!v.canonicalUrl) return v;
  const o = await oembed(v.canonicalUrl);
  if (o.ok) {
    return prisma.trackedVideo.update({
      where: { id },
      data: {
        state: 'OK',
        error: null,
        coverUrl: o.data.thumbnail_url ?? v.coverUrl,
        coverAttempts: o.data.thumbnail_url ? 0 : undefined,
        caption: o.data.title ?? v.caption,
        authorHandle: o.data.author_unique_id?.toLowerCase() ?? v.authorHandle,
        canonicalUrl: o.data.author_unique_id && v.videoId ? canonicalVideoUrl(o.data.author_unique_id.toLowerCase(), v.videoId) : v.canonicalUrl,
        lastCheckedAt: new Date(),
      },
    });
  }
  return prisma.trackedVideo.update({
    where: { id },
    data: { state: o.unavailable ? 'UNAVAILABLE' : v.state, error: o.error, lastCheckedAt: new Date() },
  });
}

/** Attach a video to the affiliate whose handle (current or past) is in its link, when it has none yet. */
async function linkByHandle(videoId: string) {
  const v = await prisma.trackedVideo.findUnique({ where: { id: videoId } });
  if (!v || v.affiliateId || !v.authorHandle) return;
  const a =
    (await prisma.affiliate.findUnique({ where: { handle: v.authorHandle }, select: { id: true } })) ??
    (await prisma.affiliateHandle.findUnique({ where: { handle: v.authorHandle }, select: { affiliateId: true } }).then((h) => (h ? { id: h.affiliateId } : null)));
  if (!a) return;
  let engagementId: string | null = null;
  if (v.campaignId) {
    const e = await prisma.engagement.upsert({
      where: { campaignId_affiliateId: { campaignId: v.campaignId, affiliateId: a.id } },
      update: {},
      create: { campaignId: v.campaignId, affiliateId: a.id, status: 'CONTENT_POSTED', postedAt: new Date() },
    });
    engagementId = e.id;
  }
  await prisma.trackedVideo.update({ where: { id: v.id }, data: { affiliateId: a.id, engagementId: v.engagementId ?? engagementId } });
}
