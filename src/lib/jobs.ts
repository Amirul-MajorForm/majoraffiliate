import { prisma } from './db';
import { config } from './config';
import { refreshAffiliate } from './affiliates';
import { enrichVideo } from './videos';
import { checkLimits, LimitError, postsInput, runActor } from './apify';
import { HttpError } from './api';
import { saveMissingVideoFiles } from './video-files';
import { saveMissingCovers } from './covers';
import { actorPostUrl } from './tiktok';

export async function enqueueProfileRefresh(affiliateId: string, trigger: 'manual' | 'schedule' | 'add' | 'import', userId?: string) {
  const open = await prisma.refreshJob.findFirst({ where: { affiliateId, kind: 'PROFILE', status: { in: ['QUEUED', 'RUNNING'] }, usedActor: false } });
  if (open) return open;
  if (trigger === 'manual' && config.manualCooldownMinutes > 0) {
    const since = new Date(Date.now() - config.manualCooldownMinutes * 60e3);
    const recent = await prisma.refreshJob.findFirst({ where: { affiliateId, kind: 'PROFILE', trigger: 'manual', createdAt: { gte: since } } });
    if (recent) throw new HttpError(429, `Refreshed recently. You can refresh again after ${config.manualCooldownMinutes} minutes.`);
  }
  return prisma.refreshJob.create({ data: { kind: 'PROFILE', trigger, affiliateId, requestedBy: userId } });
}

export async function enqueueVideoCheck(videoIds: string[], trigger: string, userId?: string) {
  if (!videoIds.length) return null;
  return prisma.refreshJob.create({ data: { kind: 'VIDEO', trigger, videoIds, requestedBy: userId } });
}

/** Run queued jobs, oldest first. Profile jobs stop early when the Apify limit is hit. */
export async function processQueue(max = config.refreshBatchSize) {
  const jobs = await prisma.refreshJob.findMany({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: max });
  for (const job of jobs) {
    const claimed = await prisma.refreshJob.updateMany({ where: { id: job.id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date() } });
    if (!claimed.count) continue;
    try {
      if (job.kind === 'PROFILE' && job.affiliateId) {
        const r = await refreshAffiliate(job.affiliateId, job.trigger, job.requestedBy ?? undefined);
        await prisma.refreshJob.update({ where: { id: job.id }, data: { status: r.ok ? 'DONE' : r.reason === 'limit' || r.reason === 'disabled' ? 'SKIPPED' : 'FAILED', error: r.ok ? null : r.error, finishedAt: new Date() } });
      } else if (job.kind === 'VIDEO') {
        for (const id of job.videoIds) {
          const exists = await prisma.trackedVideo.findUnique({ where: { id }, select: { id: true } });
          if (exists) await enrichVideo(id);
        }
        await refreshVideoMetrics(job.videoIds, job.trigger === 'stats' ? 'stats' : 'metrics').catch(() => undefined);
        await prisma.refreshJob.update({ where: { id: job.id }, data: { status: 'DONE', finishedAt: new Date() } });
      } else {
        await prisma.refreshJob.update({ where: { id: job.id }, data: { status: 'SKIPPED', finishedAt: new Date() } });
      }
    } catch (e) {
      await prisma.refreshJob.update({ where: { id: job.id }, data: { status: 'FAILED', error: e instanceof Error ? e.message : String(e), finishedAt: new Date() } });
    }
  }
  return jobs.length;
}

/** Views and likes for tracked videos come from the actor (oEmbed has no counts). One run per batch. */
export async function refreshVideoMetrics(ids: string[], trigger: 'metrics' | 'stats' = 'metrics') {
  if (!config.apifyToken || !ids.length) return;
  const found = await prisma.trackedVideo.findMany({ where: { id: { in: ids }, state: 'OK', canonicalUrl: { not: null } }, include: { affiliate: { select: { handle: true } } } });
  const urls = found.map(actorPostUrl).filter((u): u is string => !!u);
  if (!urls.length) return;
  try {
    await checkLimits(trigger === 'stats' ? 'stats' : 'lookup');
  } catch (e) {
    if (e instanceof LimitError) return;
    throw e;
  }
  const job = await prisma.refreshJob.create({ data: { kind: 'VIDEO', status: 'RUNNING', trigger, usedActor: true, startedAt: new Date(), videoIds: ids } });
  try {
    const items = await runActor(postsInput(urls));
    for (const it of items) {
      if (!it.id) continue;
      await prisma.trackedVideo.updateMany({
        where: { videoId: String(it.id) },
        data: {
          views: it.playCount != null ? BigInt(it.playCount) : undefined,
          likes: it.diggCount ?? undefined,
          comments: it.commentCount ?? undefined,
          shares: it.shareCount ?? undefined,
          postedAt: it.createTimeISO ? new Date(it.createTimeISO) : undefined,
          coverUrl: it.videoMeta?.coverUrl ?? undefined,
          coverAttempts: it.videoMeta?.coverUrl ? 0 : undefined, // a fresh link: try saving it again
          metricsAt: new Date(),
        },
      });
    }
    await prisma.refreshJob.update({ where: { id: job.id }, data: { status: 'DONE', finishedAt: new Date() } });
  } catch (e) {
    await prisma.refreshJob.update({ where: { id: job.id }, data: { status: 'FAILED', error: String(e), finishedAt: new Date() } });
  }
}

/** Queue profiles whose refresh is due. Blacklisted creators are not refreshed automatically. */
export async function scheduleDue(now = new Date()) {
  if (!config.apifyToken) return 0;
  const pending = await prisma.trackedVideo.findMany({ where: { state: 'PENDING' }, take: 20, select: { id: true } });
  const queuedVideo = await prisma.refreshJob.findFirst({ where: { kind: 'VIDEO', status: 'QUEUED' } });
  if (pending.length && !queuedVideo) await enqueueVideoCheck(pending.map((p) => p.id), 'schedule');
  // Queue nothing while a cap is reached: those profiles stay due and go first once it clears.
  try {
    await checkLimits();
  } catch (e) {
    if (e instanceof LimitError) return 0;
    throw e;
  }
  const due = await prisma.affiliate.findMany({
    where: { isBlacklisted: false, nextRefreshAt: { lte: now }, enrichmentStatus: { not: 'NOT_FOUND' } },
    orderBy: { nextRefreshAt: 'asc' },
    take: config.refreshBatchSize,
    select: { id: true },
  });
  for (const a of due) await enqueueProfileRefresh(a.id, 'schedule');
  return due.length;
}

let running = false;
export async function tick() {
  if (running) return;
  running = true;
  try {
    // Saved copies of client videos go first, a few per tick: there are few of them, and a large
    // profile backlog would otherwise use up the hourly cap before they ever get a turn.
    await saveMissingVideoFiles().catch((e) => console.error('[video files]', e));
    await saveMissingCovers().catch((e) => console.error('[covers]', e));
    await scheduleDue();
    await processQueue();
  } catch (e) {
    console.error('[scheduler]', e);
  } finally {
    running = false;
  }
}

/** Fire and forget: used after a manual action so the user does not wait on the actor. */
export function kick() {
  void tick();
}
