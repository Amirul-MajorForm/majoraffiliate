// Saved cover images for tracked client videos. TikTok's cover links are signed and stop working
// after a while, so each cover is copied into our bucket once and served from there.
// Free: the image comes straight from TikTok's CDN, no Apify run.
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
  if (saved) console.log(`[covers] saved ${saved} cover${saved === 1 ? '' : 's'}`);
  return { saved, failed };
}
