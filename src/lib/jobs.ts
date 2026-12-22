import { prisma } from './db';
import { config } from './config';
import { refreshAffiliate } from './affiliates';
import { enrichVideo } from './videos';
import { checkLimits, LimitError, postsInput, runActor } from './apify';
import { HttpError } from './api';
import { saveMissingVideoFiles } from './video-files';
import { saveMissingCovers } from './covers';
import { saveMissingAvatars } from './avatars';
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

/** Jobs a person asked for. They run before downloads and the background profile schedule. */
export const PRIORITY_TRIGGERS = ['stats', 'manual', 'add'];

/** Run queued jobs, oldest first. With `priority`, only jobs a person asked for. */
export async function processQueue(max = config.refreshBatchSize, opts: { priority?: boolean } = {}) {
  const jobs = await prisma.refreshJob.findMany({
    where: { status: 'QUEUED', ...(opts.priority ? { trigger: { in: PRIORITY_TRIGGERS } } : {}) },
    orderBy: { createdAt: 'asc' },
    take: max,
  });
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
        const r = await refreshVideoMetrics(job.videoIds, job.trigger === 'stats' ? 'stats' : 'metrics').catch((e) => ({ skipped: e instanceof Error ? e.message : String(e) }));
        // A skipped stats run (cap reached, no token) is recorded so it shows on Background jobs.
        await prisma.refreshJob.update({ where: { id: job.id }, data: { status: r?.skipped ? 'SKIPPED' : 'DONE', error: r?.skipped ?? null, finishedAt: new Date() } });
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
export async function refreshVideoMetrics(ids: string[], trigger: 'metrics' | 'stats' = 'metrics'): Promise<{ skipped?: string } | void> {
  if (!config.apifyToken) return { skipped: 'TikTok lookups are off: no Apify token is set.' };
  if (!ids.length) return;
  const found = await prisma.trackedVideo.findMany({ where: { id: { in: ids }, state: 'OK', canonicalUrl: { not: null } }, include: { affiliate: { select: { handle: true } } } });
  const urls = found.map(actorPostUrl).filter((u): u is string => !!u);
  if (!urls.length) return;
  try {
    await checkLimits(trigger === 'stats' ? 'stats' : 'lookup');
  } catch (e) {
    if (e instanceof LimitError) return { skipped: e.message };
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

/** What the scheduler is doing. Kept on globalThis so every bundle of the server shares one copy. */
export type SchedulerState = { running: boolean; startedAt: number | null; step: string; lastFinishedAt: number | null; lastError: string | null; stuckResets: number };
export function schedulerState(): SchedulerState {
  const g = globalThis as unknown as { __mfTick?: SchedulerState };
  return (g.__mfTick ??= { running: false, startedAt: null, step: 'idle', lastFinishedAt: null, lastError: null, stuckResets: 0 });
}

/** A pass that runs longer than this is treated as stuck, so it can't block every later pass. */
const STUCK_MS = 20 * 60e3;
/** Jobs left RUNNING this long were cut off (restart, crash, hang). */
const STALE_JOB_MS = 30 * 60e3;

/** Mark jobs cut off by a restart or a hang as failed, so they stop blocking new ones. */
export async function failStaleJobs(now = Date.now()) {
  const r = await prisma.refreshJob.updateMany({
    where: { status: 'RUNNING', startedAt: { lt: new Date(now - STALE_JOB_MS) } },
    data: { status: 'FAILED', error: 'Stopped before it finished (the app restarted or the run hung).', finishedAt: new Date(now) },
  });
  if (r.count) console.log(`[scheduler] marked ${r.count} stuck job(s) as failed`);
  return r.count;
}

export async function tick() {
  const st = schedulerState();
  if (st.running) {
    if (!st.startedAt || Date.now() - st.startedAt < STUCK_MS) return;
    console.error(`[scheduler] last pass stuck on "${st.step}" for ${Math.round((Date.now() - st.startedAt) / 60e3)} min: starting a new one`);
    st.stuckResets++;
  }
  st.running = true;
  const mine = (st.startedAt = Date.now());
  const step = async (name: string, fn: () => Promise<unknown>) => {
    st.step = name;
    await fn().catch((e) => {
      st.lastError = `${name}: ${e instanceof Error ? e.message : String(e)}`;
      console.error(`[scheduler] ${name}`, e);
    });
  };
  try {
    await step('cleaning up stuck jobs', () => failStaleJobs());
    // What a person asked for (Refresh stats, Refresh data, new affiliates) goes first.
    await step('running requested refreshes', () => processQueue(config.refreshBatchSize, { priority: true }));
    // Saved copies of client videos next, a few per pass, ahead of the background profile schedule.
    await step('saving client videos', () => saveMissingVideoFiles());
    await step('saving covers', () => saveMissingCovers());
    await step('saving profile photos', () => saveMissingAvatars());
    await step('scheduling profile refreshes', () => scheduleDue());
    await step('running queued jobs', () => processQueue());
  } finally {
    // A pass that was given up on as stuck must not clear the flag of the pass that replaced it.
    if (st.startedAt === mine) {
      st.running = false;
      st.step = 'idle';
      st.lastFinishedAt = Date.now();
    }
  }
}

/** Fire and forget: used after a manual action so the user does not wait on the actor. */
export function kick() {
  void tick();
}
