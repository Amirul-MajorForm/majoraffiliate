// Saved copies of tracked client videos, so they play in the app even when TikTok's embed
// refuses (for example videos with TikTok Shop links on desktop).
// Only videos tracked for a campaign are saved. Public feed posts are never downloaded.
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { config } from './config';
import { getStore } from './storage';
import { checkLimits, LimitError, runActor, type ApifyItem } from './apify';
import { actorPostUrl } from './tiktok';

export const MAX_FILE_ATTEMPTS = 3;
export const MAX_FILE_BYTES = 300 * 1024 * 1024;
const BATCH = 3;

class ShopVideoError extends Error {
  constructor() {
    super('TikTok does not release the file for videos with TikTok Shop links, so it cannot be saved.');
  }
}

let announced = false;
function log(msg: string) {
  console.log(`[video files] ${msg}`);
}

/** Client videos that still need a saved copy. */
export const needsFile: Prisma.TrackedVideoWhereInput = {
  campaignId: { not: null },
  state: 'OK',
  videoId: { not: null },
  canonicalUrl: { not: null },
  fileKey: null,
  fileAttempts: { lt: MAX_FILE_ATTEMPTS },
};

export function fileKeyFor(videoId: string) {
  return `videos/${videoId}.mp4`;
}

/** Fetch a media link from the actor's output. The Apify token is only ever sent to api.apify.com. */
async function fetchMedia(url: string): Promise<Response> {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new Error('Video link is not https.');
  const headers: Record<string, string> = {};
  if (u.hostname === 'api.apify.com') headers.authorization = `Bearer ${config.apifyToken}`;
  const res = await fetch(u, { headers, redirect: 'follow', signal: AbortSignal.timeout(180_000) });
  if (!res.ok || !res.body) throw new Error(`Video download returned ${res.status}.`);
  const len = Number(res.headers.get('content-length'));
  if (len && len > MAX_FILE_BYTES) throw new Error('Video file is larger than 300 MB.');
  const type = res.headers.get('content-type') ?? '';
  if (type && !/^video\/|^application\/octet-stream|^binary\//i.test(type)) throw new Error(`Not a video file (${type}).`);
  return res;
}

/**
 * Save up to `max` missing client videos: one actor run with video download on, then copy each
 * file into our bucket. Does nothing when storage or the Apify token is not set up.
 */
export async function saveMissingVideoFiles(max = BATCH): Promise<{ saved: number; failed: number; skipped?: string }> {
  const store = getStore();
  if (!announced) {
    announced = true;
    log(!store ? 'off: S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are not all set' : !config.apifyToken ? 'off: APIFY_TOKEN is not set' : 'on: client videos will be saved to the bucket');
  }
  if (!store) return { saved: 0, failed: 0, skipped: 'no storage' };
  if (!config.apifyToken) return { saved: 0, failed: 0, skipped: 'no token' };
  const found = await prisma.trackedVideo.findMany({ where: needsFile, orderBy: { createdAt: 'asc' }, take: max, include: { affiliate: { select: { handle: true } } } });
  const videos = found.flatMap((v) => {
    const postUrl = actorPostUrl(v);
    return postUrl ? [{ ...v, postUrl }] : [];
  });
  const noHandle = found.filter((v) => !actorPostUrl(v));
  if (noHandle.length) {
    // Without the creator's handle the actor refuses the link, so these can't be saved.
    await prisma.trackedVideo.updateMany({ where: { id: { in: noHandle.map((v) => v.id) } }, data: { fileAttempts: MAX_FILE_ATTEMPTS, fileError: "We don't know which creator posted this video, so it can't be downloaded. Link it to an affiliate." } });
  }
  if (!videos.length) return { saved: 0, failed: 0 };
  try {
    await checkLimits();
  } catch (e) {
    if (e instanceof LimitError) {
      log(`waiting: ${videos.length}+ client videos to save, but the Apify cap is reached (${e.message})`);
      return { saved: 0, failed: 0, skipped: 'limit' };
    }
    throw e;
  }
  log(`downloading ${videos.length} client video(s) through Apify`);
  const ids = videos.map((v) => v.id);
  const job = await prisma.refreshJob.create({ data: { kind: 'VIDEO', status: 'RUNNING', trigger: 'download', usedActor: true, startedAt: new Date(), videoIds: ids } });
  let items: ApifyItem[];
  try {
    items = await runActor({ postURLs: videos.map((v) => v.postUrl), resultsPerPage: 1, shouldDownloadVideos: true }, 300);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await prisma.trackedVideo.updateMany({ where: { id: { in: ids } }, data: { fileAttempts: { increment: 1 }, fileError: error } });
    await prisma.refreshJob.update({ where: { id: job.id }, data: { status: 'FAILED', error, finishedAt: new Date() } });
    log(`Apify download run failed: ${error}`);
    return { saved: 0, failed: videos.length };
  }
  const byId = new Map(items.filter((i) => i.id).map((i) => [String(i.id), i]));
  let saved = 0;
  let failed = 0;
  for (const v of videos) {
    const it = byId.get(v.videoId!);
    const url = it?.mediaUrls?.find((m) => typeof m === 'string' && m.startsWith('https://'));
    try {
      if (!it) throw new Error('TikTok did not return this video. It may be private or removed.');
      if (!url && it.hasTikTokShopProduct) throw new ShopVideoError();
      if (!url) throw new Error('No video file came back for this post.');
      const res = await fetchMedia(url);
      const key = fileKeyFor(v.videoId!);
      let bytes = 0;
      const counted = res.body!.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, ctl) {
            bytes += chunk.byteLength;
            if (bytes > MAX_FILE_BYTES) throw new Error('Video file is larger than 300 MB.');
            ctl.enqueue(chunk);
          },
        }),
      );
      await store.put(key, counted, 'video/mp4');
      await prisma.trackedVideo.update({
        where: { id: v.id },
        data: {
          fileKey: key,
          fileBytes: bytes,
          fileStoredAt: new Date(),
          fileError: null,
          fileAttempts: { increment: 1 },
          // The same run brings fresh counts, so keep them.
          views: it.playCount != null ? BigInt(it.playCount) : undefined,
          likes: it.diggCount ?? undefined,
          comments: it.commentCount ?? undefined,
          shares: it.shareCount ?? undefined,
          metricsAt: it.playCount != null ? new Date() : undefined,
        },
      });
      saved++;
      log(`saved ${key} (${Math.round(bytes / 1024)} KB)`);
    } catch (e) {
      failed++;
      const error = e instanceof Error ? e.message : String(e);
      log(`could not save video ${v.videoId}: ${error}`);
      // Retrying a Shop video never helps, so give up at once and save the runs.
      const attempts = e instanceof ShopVideoError ? { set: MAX_FILE_ATTEMPTS } : { increment: 1 };
      await prisma.trackedVideo.update({ where: { id: v.id }, data: { fileAttempts: attempts, fileError: error } });
    }
  }
  await prisma.refreshJob.update({ where: { id: job.id }, data: { status: failed && !saved ? 'FAILED' : 'DONE', error: failed ? `${failed} of ${videos.length} not saved` : null, finishedAt: new Date() } });
  return { saved, failed };
}

/** Remove a saved copy from the bucket. Never throws: the database record is what matters. */
export async function removeVideoFile(fileKey: string | null) {
  const store = getStore();
  if (!store || !fileKey) return;
  await store.remove(fileKey).catch((e) => console.error('[video-files] remove failed', fileKey, e));
}
