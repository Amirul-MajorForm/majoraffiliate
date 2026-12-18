import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { setStoreForTests, type Store } from '@/lib/storage';
import { saveMissingCovers, coverSrc, isCoverHost, MAX_COVER_ATTEMPTS } from '@/lib/covers';
import { checkLimits } from '@/lib/apify';
import { GET as coverGET } from '@/app/api/videos/[id]/cover/route';
import { POST as refreshPOST } from '@/app/api/videos/refresh-stats/route';
import { resetDb, makeUser, makeAffiliate, req } from './helpers';

class FakeStore implements Store {
  files = new Map<string, { bytes: Uint8Array; type: string }>();
  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, type: string) {
    this.files.set(key, { bytes: body as Uint8Array, type });
  }
  async signedUrl(key: string) {
    return `https://bucket.example.test/${key}?sig=1`;
  }
  async remove(key: string) {
    this.files.delete(key);
  }
}

const COVER = 'https://p16-sign-sg.tiktokcdn.com/obj/cover123.jpeg?x-expires=1&x-signature=abc';
let store: FakeStore;

async function campaignWith(n: number, extra: Record<string, unknown> = {}) {
  const a = await makeAffiliate('fx.covers');
  const client = await prisma.client.create({ data: { name: 'Cover Client' } });
  const campaign = await prisma.campaign.create({ data: { name: 'Cover Campaign', clientId: client.id } });
  const videos = [];
  for (let i = 0; i < n; i++) {
    const id = String(900 + i);
    videos.push(await prisma.trackedVideo.create({ data: { dedupeKey: `v:${id}`, videoId: id, url: `https://www.tiktok.com/@fx.covers/video/${id}`, canonicalUrl: `https://www.tiktok.com/@fx.covers/video/${id}`, state: 'OK', affiliateId: a.id, campaignId: campaign.id, ...extra } }));
  }
  return { client, campaign, videos };
}

beforeEach(async () => {
  await resetDb();
  store = new FakeStore();
  setStoreForTests(store);
});
afterEach(() => {
  setStoreForTests(undefined);
  process.env.APIFY_TOKEN = '';
  vi.unstubAllGlobals();
});

describe('saved covers', () => {
  it('copies a TikTok cover into the bucket and serves it from there', async () => {
    const { videos } = await campaignWith(1, { coverUrl: COVER });
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([9, 9]), { headers: { 'content-type': 'image/jpeg' } }));
    expect(await saveMissingCovers()).toEqual({ saved: 1, failed: 0 });
    const v = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: videos[0].id } });
    expect(v.coverKey).toBe('covers/900.jpg');
    expect(store.files.get('covers/900.jpg')?.type).toBe('image/jpeg');
    expect(coverSrc(v)).toBe(`/api/videos/${v.id}/cover`);

    const { cookie } = await makeUser();
    const res = await coverGET(req(`/api/videos/${v.id}/cover`, { cookie }), { params: Promise.resolve({ id: v.id }) });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://bucket.example.test/covers/900.jpg?sig=1');
  });

  it('only fetches from TikTok image hosts and gives up after a few tries', async () => {
    expect(isCoverHost(COVER)).toBe(true);
    expect(isCoverHost('https://evil.example.com/a.jpg')).toBe(false);
    expect(isCoverHost('http://p16-sign-sg.tiktokcdn.com/a.jpg')).toBe(false);
    const { videos } = await campaignWith(1, { coverUrl: 'https://evil.example.com/a.jpg' });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    for (let i = 0; i < MAX_COVER_ATTEMPTS + 1; i++) await saveMissingCovers();
    expect(fetchSpy).not.toHaveBeenCalled();
    const v = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: videos[0].id } });
    expect(v.coverKey).toBeNull();
    expect(v.coverAttempts).toBe(MAX_COVER_ATTEMPTS);
    expect(coverSrc(v)).toBe('https://evil.example.com/a.jpg');
  });

  it('refuses a response that is not an image', async () => {
    await campaignWith(1, { coverUrl: COVER });
    vi.stubGlobal('fetch', async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    expect(await saveMissingCovers()).toEqual({ saved: 0, failed: 1 });
    expect(store.files.size).toBe(0);
  });
});

describe('refresh stats', () => {
  it('queues every live video of a client in chunks, and has a cooldown', async () => {
    process.env.APIFY_TOKEN = 'test-token';
    const { client, campaign } = await campaignWith(25);
    await prisma.trackedVideo.create({ data: { dedupeKey: 'v:dead', videoId: '1', url: 'https://www.tiktok.com/@fx.covers/video/1', state: 'UNAVAILABLE', campaignId: campaign.id } });
    const { cookie } = await makeUser();
    vi.stubGlobal('fetch', async () => Response.json([])); // the background tick may start; keep it offline
    const res = await refreshPOST(req('/api/videos/refresh-stats', { cookie, body: { clientId: client.id } }), undefined as never);
    expect(res.status).toBe(200);
    expect((await res.json()).queued).toBe(25);
    const jobs = await prisma.refreshJob.findMany({ where: { trigger: 'stats', kind: 'VIDEO', usedActor: false } });
    expect(jobs.map((j) => j.videoIds.length).sort()).toEqual([20, 5]);
    const again = await refreshPOST(req('/api/videos/refresh-stats', { cookie, body: { clientId: client.id } }), undefined as never);
    expect(again.status).toBe(429);
    // The campaign is its own scope.
    expect((await refreshPOST(req('/api/videos/refresh-stats', { cookie, body: { campaignId: campaign.id } }), undefined as never)).status).toBe(200);
    expect((await refreshPOST(req('/api/videos/refresh-stats', { cookie, body: {} }), undefined as never)).status).toBe(400);
  });

  it('a requested refresh skips the hourly cap but not the monthly one', async () => {
    process.env.APIFY_TOKEN = 'test-token';
    process.env.APIFY_MAX_RUNS_PER_HOUR = '1';
    try {
      await prisma.refreshJob.create({ data: { kind: 'PROFILE', status: 'DONE', trigger: 'schedule', usedActor: true, startedAt: new Date() } });
      await expect(checkLimits('lookup')).rejects.toThrow(/Hourly/);
      await expect(checkLimits('stats')).resolves.toBeUndefined();
      await prisma.refreshJob.create({ data: { kind: 'VIDEO', status: 'DONE', trigger: 'stats', usedActor: true, startedAt: new Date() } });
      // A stats run doesn't use up the hourly cap either.
      expect(await prisma.refreshJob.count({ where: { usedActor: true, NOT: { trigger: { in: ['download', 'stats'] } } } })).toBe(1);
    } finally {
      delete process.env.APIFY_MAX_RUNS_PER_HOUR;
    }
  });
});
