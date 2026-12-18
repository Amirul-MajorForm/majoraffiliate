// Saved cover images for tracked client videos. TikTok's cover links are signed and stop working
// after a while, so each cover is copied into our bucket once and served from there.
// Free: the image comes straight from TikTok's CDN, no Apify run.
import { spawn } from 'node:child_process';
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { getStore } from './storage';

export const MAX_COVER_ATTEMPTS = 3;
export const MAX_COVER_BYTES = 5 * 1024 * 1024;
const BATCH = 20;

/** Hosts TikTok serves cover images from. Anything else is not fetched. */
const COVER_HOSTS = /(^|\.)(tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|byteimg\.com|ibyteimg\.com|ibytedtos\.com|muscdn\.com|tiktok\.com|tiktokv\.com)$/i;

export const needsCover: Prisma.TrackedVideoWhereInput = {
  coverUrl: { not: null },
  coverKey: null,
  coverAttempts: { lt: MAX_COVER_ATTEMPTS },
};

/**
 * Videos with a saved copy but no usable cover link (TikTok gave none, or the link never worked):
 * take a frame from the saved video instead. Uses the attempts after the link ones.
 */
export const needsFrame: Prisma.TrackedVideoWhereInput = {
  coverKey: null,
  fileKey: { not: null },
  coverAttempts: { lt: MAX_COVER_ATTEMPTS * 2 },
  OR: [{ coverUrl: null }, { coverAttempts: { gte: MAX_COVER_ATTEMPTS } }],
};

class NoFfmpeg extends Error {}
let ffmpegMissing = false;

/** One JPEG frame, half a second in, scaled to tile size. Needs ffmpeg on the server. */
export function grabFrame(source: string, timeoutMs = 60_000): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-ss', '0.5', '-i', source, '-frames:v', '1', '-vf', 'scale=540:-2', '-f', 'image2', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'];
    const p = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d: Buffer) => out.push(d));
    p.stderr.on('data', (d: Buffer) => (err += d.toString()));
    p.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(e.code === 'ENOENT' ? new NoFfmpeg('ffmpeg is not installed') : e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      const bytes = new Uint8Array(Buffer.concat(out));
      if (code === 0 && bytes.length) resolve(bytes);
      else reject(new Error(`ffmpeg could not read a frame${err ? `: ${err.trim().slice(0, 200)}` : ''}`));
    });
  });
}

export function coverKeyFor(v: { id: string; videoId: string | null }) {
  return `covers/${v.videoId ?? v.id}.jpg`;
}

/** The image to show on a tile: our saved copy when there is one, else TikTok's link. */
export function coverSrc(v: { id: string; coverKey: string | null; coverUrl: string | null }): string | null {
  return v.coverKey ? `/api/videos/${v.id}/cover` : v.coverUrl;
}

export function isCoverHost(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && COVER_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

async function fetchCover(url: string): Promise<{ bytes: Uint8Array; type: string }> {
  if (!isCoverHost(url)) throw new Error('Cover link is not on a TikTok image host.');
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Cover download returned ${res.status}.`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!/^image\//i.test(type)) throw new Error(`Not an image (${type || 'unknown type'}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length) throw new Error('Cover image was empty.');
  if (bytes.length > MAX_COVER_BYTES) throw new Error('Cover image is over 5 MB.');
  return { bytes, type };
}

/** Copy up to `max` covers into the bucket. Does nothing when storage isn't set up. */
export async function saveMissingCovers(max = BATCH): Promise<{ saved: number; failed: number }> {
  const store = getStore();
  if (!store) return { saved: 0, failed: 0 };
  const found = await prisma.trackedVideo.findMany({ where: needsCover, orderBy: { createdAt: 'desc' }, take: max, select: { id: true, videoId: true, coverUrl: true } });
  let saved = 0;
  let failed = 0;
  for (const v of found) {
    const key = coverKeyFor(v);
    try {
      const { bytes, type } = await fetchCover(v.coverUrl!);
      await store.put(key, bytes, type);
      await prisma.trackedVideo.update({ where: { id: v.id }, data: { coverKey: key } });
      saved++;
    } catch (e) {
      failed++;
      await prisma.trackedVideo.update({ where: { id: v.id }, data: { coverAttempts: { increment: 1 } } });
      console.log(`[covers] could not save cover for video ${v.videoId ?? v.id}: ${(e as Error).message}`);
    }
  }
  if (!ffmpegMissing) {
    const frames = await prisma.trackedVideo.findMany({ where: needsFrame, orderBy: { createdAt: 'desc' }, take: max, select: { id: true, videoId: true, fileKey: true, coverAttempts: true } });
    for (const v of frames) {
      const key = coverKeyFor(v);
      try {
        const source = await store.signedUrl(v.fileKey!, 10 * 60);
        const bytes = await grabFrame(source);
        await store.put(key, bytes, 'image/jpeg');
        // A frame from our own copy never expires, so it doesn't matter that the TikTok link failed.
        await prisma.trackedVideo.update({ where: { id: v.id }, data: { coverKey: key } });
        saved++;
      } catch (e) {
        if (e instanceof NoFfmpeg) {
          ffmpegMissing = true;
          console.log('[covers] ffmpeg is not installed, so covers cannot be taken from saved videos');
          break;
        }
        failed++;
        // Jump past the link attempts so this video stays on the frame path.
        await prisma.trackedVideo.update({ where: { id: v.id }, data: { coverAttempts: Math.max(v.coverAttempts, MAX_COVER_ATTEMPTS) + 1 } });
        console.log(`[covers] could not take a frame for video ${v.videoId ?? v.id}: ${(e as Error).message}`);
      }
    }
  }
  if (saved) console.log(`[covers] saved ${saved} cover${saved === 1 ? '' : 's'}`);
  return { saved, failed };
}
