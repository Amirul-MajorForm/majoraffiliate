// Saved profile photos. TikTok's photo links are signed and stop working after a few days, so each
// photo is copied into our bucket once and served from there. Free: no Apify run.
import { createHash } from 'node:crypto';
import { prisma } from './db';
import { getStore } from './storage';
import { isCoverHost, MAX_COVER_BYTES } from './covers';

export const MAX_AVATAR_ATTEMPTS = 3;
const BATCH = 40;

export { avatarSrc } from './avatar-src';

type Due = { id: string; avatarUrl: string; avatarTried: string | null; avatarAttempts: number };

/** Profiles whose current photo link isn't saved yet and still has tries left. */
export function dueAvatars(max = BATCH) {
  return prisma.$queryRaw<Due[]>`
    SELECT "id", "avatarUrl", "avatarTried", "avatarAttempts" FROM "Affiliate"
    WHERE "avatarUrl" IS NOT NULL
      AND "avatarSrc" IS DISTINCT FROM "avatarUrl"
      AND ("avatarTried" IS DISTINCT FROM "avatarUrl" OR "avatarAttempts" < ${MAX_AVATAR_ATTEMPTS})
    ORDER BY "updatedAt" DESC
    LIMIT ${max}`;
}

class Expired extends Error {}

async function fetchAvatar(url: string): Promise<{ bytes: Uint8Array; type: string }> {
  if (!isCoverHost(url)) throw new Error('Photo link is not on a TikTok image host.');
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  if ([401, 403, 404, 410].includes(res.status)) throw new Expired(`Photo link returned ${res.status}.`);
  if (!res.ok) throw new Error(`Photo download returned ${res.status}.`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!/^image\//i.test(type)) throw new Error(`Not an image (${type || 'unknown type'}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_COVER_BYTES) throw new Error('Photo is empty or over 5 MB.');
  return { bytes, type };
}

/**
 * Copy up to `max` profile photos into the bucket. A link that has already expired is given up on
 * after a few tries and the profile is moved up for its next refresh, which brings a fresh link.
 */
export async function saveMissingAvatars(max = BATCH): Promise<{ saved: number; failed: number; refreshing: number }> {
  const store = getStore();
  if (!store) return { saved: 0, failed: 0, refreshing: 0 };
  const due = await dueAvatars(max);
  let saved = 0, failed = 0, refreshing = 0;
  for (const a of due) {
    const key = `avatars/${a.id}-${createHash('sha1').update(a.avatarUrl).digest('hex').slice(0, 10)}.jpg`;
    try {
      const { bytes, type } = await fetchAvatar(a.avatarUrl);
      await store.put(key, bytes, type);
      await prisma.affiliate.update({ where: { id: a.id }, data: { avatarKey: key, avatarSrc: a.avatarUrl, avatarTried: a.avatarUrl, avatarAttempts: 0 } });
      saved++;
    } catch (e) {
      failed++;
      const attempts = a.avatarTried === a.avatarUrl ? a.avatarAttempts + 1 : 1;
      const giveUp = e instanceof Expired && attempts >= MAX_AVATAR_ATTEMPTS;
      await prisma.affiliate.update({
        where: { id: a.id },
        data: { avatarTried: a.avatarUrl, avatarAttempts: attempts, ...(giveUp ? { nextRefreshAt: new Date() } : {}) },
      });
      if (giveUp) refreshing++;
    }
  }
  if (saved || refreshing) console.log(`[avatars] saved ${saved} photo${saved === 1 ? '' : 's'}${refreshing ? `, ${refreshing} expired link(s) moved up for a profile refresh` : ''}`);
  return { saved, failed, refreshing };
}
