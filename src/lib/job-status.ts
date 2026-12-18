import { prisma } from './db';
import { config } from './config';
import { getStore } from './storage';
import { usage } from './apify';
import { PRIORITY_TRIGGERS, schedulerState } from './jobs';
import { MAX_FILE_ATTEMPTS, needsFile } from './video-files';

/** Client videos: those in a campaign, which are the ones the app saves and tracks stats for. */
const clientVideo = { campaignId: { not: null } } as const;

/** Everything the Background jobs page shows. No personal details. */
export async function jobStatus() {
  const [runs, queuedPriority, queuedOther, running, oldestQueued, problems, total, saved, waiting, gaveUp, unavailable, unresolved, noStats, latestStats, topErrors] = await Promise.all([
    usage(),
    prisma.refreshJob.count({ where: { status: 'QUEUED', trigger: { in: PRIORITY_TRIGGERS } } }),
    prisma.refreshJob.count({ where: { status: 'QUEUED', NOT: { trigger: { in: PRIORITY_TRIGGERS } } } }),
    prisma.refreshJob.count({ where: { status: 'RUNNING' } }),
    prisma.refreshJob.findFirst({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
    prisma.refreshJob.findMany({ where: { status: { in: ['FAILED', 'SKIPPED'] } }, orderBy: { finishedAt: 'desc' }, take: 12, select: { id: true, kind: true, trigger: true, status: true, error: true, finishedAt: true } }),
    prisma.trackedVideo.count({ where: clientVideo }),
    prisma.trackedVideo.count({ where: { ...clientVideo, fileKey: { not: null } } }),
    prisma.trackedVideo.count({ where: needsFile }),
    prisma.trackedVideo.count({ where: { ...clientVideo, state: 'OK', fileKey: null, fileAttempts: { gte: MAX_FILE_ATTEMPTS } } }),
    prisma.trackedVideo.count({ where: { ...clientVideo, state: 'UNAVAILABLE' } }),
    prisma.trackedVideo.count({ where: { ...clientVideo, state: { in: ['OK', 'PENDING'] }, OR: [{ videoId: null }, { canonicalUrl: null }] } }),
    prisma.trackedVideo.count({ where: { ...clientVideo, state: 'OK', metricsAt: null } }),
    prisma.trackedVideo.findFirst({ where: { ...clientVideo, metricsAt: { not: null } }, orderBy: { metricsAt: 'desc' }, select: { metricsAt: true } }),
    prisma.trackedVideo.groupBy({ by: ['fileError'], where: { ...clientVideo, state: 'OK', fileKey: null, fileError: { not: null } }, _count: { _all: true }, orderBy: { _count: { fileError: 'desc' } }, take: 5 }),
  ]);
  const st = schedulerState();
  return {
    setup: { apify: !!config.apifyToken, storage: !!getStore(), scheduler: config.schedulerEnabled },
    scheduler: { running: st.running, step: st.step, startedAt: st.startedAt, lastFinishedAt: st.lastFinishedAt, lastError: st.lastError, stuckResets: st.stuckResets },
    runs,
    queue: { priority: queuedPriority, other: queuedOther, running, oldestQueuedAt: oldestQueued?.createdAt ?? null },
    videos: { total, saved, waiting, gaveUp, unavailable, unresolved, noStats, latestStatsAt: latestStats?.metricsAt ?? null },
    downloadErrors: topErrors.map((e) => ({ error: e.fileError ?? '', count: e._count._all })),
    problems,
  };
}
export type JobStatus = Awaited<ReturnType<typeof jobStatus>>;
