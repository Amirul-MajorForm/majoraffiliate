import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { setStoreForTests, type Store } from '@/lib/storage';
import { saveMissingVideoFiles, MAX_FILE_ATTEMPTS } from '@/lib/video-files';
import { fileStatus } from '@/lib/video-file-status';
import { checkLimits } from '@/lib/apify';
import { GET as fileGET } from '@/app/api/videos/[id]/file/route';
import { DELETE as videoDELETE } from '@/app/api/videos/[id]/route';
import { resetDb, makeUser, req, ctx, makeAffiliate } from './helpers';

/** One output item of the downloader actor. */
function dl(videoId: string, downloadUrl: string | null, extra: Record<string, unknown> = {}) {
  const sourceUrl = `https://www.tiktok.com/@fx.files${videoId}/video/${videoId}`;
  return { sourceUrl, downloadUrl, status: downloadUrl ? 'succeeded' : 'failed', error: null, inputSource: { url: sourceUrl }, ...extra };
}

const MEDIA = 'https://api.apify.com/v2/key-value-stores/kv1/records/video-111.mp4';

class FakeStore implements Store {
  files = new Map<string, Uint8Array>();
  removed: string[] = [];
  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array) {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer());
    this.files.set(key, bytes);
  }
  async signedUrl(key: string) {
    return `https://bucket.example.test/${key}?sig=1`;
  }
  async remove(key: string) {
    this.removed.push(key);
    this.files.delete(key);
  }
}

let store: FakeStore;
let calls: { url: string; auth: string | null }[];

function stubFetch(opts: { items?: unknown[]; media?: Response | (() => Response); actorStatus?: number } = {}) {
  calls = [];
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    calls.push({ url, auth });
    if (url.includes('/acts/')) {
      if (opts.actorStatus) return new Response('nope', { status: opts.actorStatus });
      return Response.json(opts.items ?? []);
    }
    if (url.startsWith('https://api.apify.com/v2/key-value-stores/') || url.startsWith('https://cdn.example.test/')) {
      const m = opts.media;
      return typeof m === 'function' ? m() : m ?? new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'content-type': 'video/mp4' } });
    }
    return new Response('unexpected', { status: 500 });
  });
}

async function clientVideo(videoId = '111', extra: Record<string, unknown> = {}) {
  const a = await makeAffiliate(`fx.files${videoId}`);
  const client = await prisma.client.create({ data: { name: `Fixture Client ${videoId}` } });
  const campaign = await prisma.campaign.create({ data: { name: 'Fixture Campaign', clientId: client.id } });
  return prisma.trackedVideo.create({
    data: {
      dedupeKey: `v:${videoId}`,
      videoId,
      url: `https://www.tiktok.com/@fx.files/video/${videoId}`,
      canonicalUrl: `https://www.tiktok.com/@fx.files/video/${videoId}`,
      state: 'OK',
      affiliateId: a.id,
      campaignId: campaign.id,
      ...extra,
    },
  });
}

beforeEach(async () => {
  await resetDb();
  store = new FakeStore();
  setStoreForTests(store);
  process.env.APIFY_TOKEN = 'test-token';
});
afterEach(() => {
  setStoreForTests(undefined);
  process.env.APIFY_TOKEN = '';
  vi.unstubAllGlobals();
});

describe('saved copies of client videos', () => {
  it('marks a deleted or private video as unavailable instead of retrying it', async () => {
    const v = await clientVideo();
    stubFetch({ items: [dl('111', null, { status: 'unavailable', error: 'The post does not exist, or it is private or deleted.' })] });
    await saveMissingVideoFiles();
    const after = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.state).toBe('UNAVAILABLE');
    expect(after.fileAttempts).toBe(MAX_FILE_ATTEMPTS);
    expect(after.error).toMatch(/private or deleted/);
  });

  it('downloads a client video into the bucket', async () => {
    const v = await clientVideo();
    stubFetch({ items: [dl('111', MEDIA)] });
    expect(await saveMissingVideoFiles()).toEqual({ saved: 1, failed: 0 });
    const after = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.fileKey).toBe('videos/111.mp4');
    expect(after.fileBytes).toBe(4);
    expect(store.files.get('videos/111.mp4')).toEqual(new Uint8Array([1, 2, 3, 4]));
    const actor = calls.find((c) => c.url.includes('/acts/'))!;
    expect(actor.url).toContain('epctex~tiktok-video-downloader');
    expect(actor.url).toContain('timeout=300');
    // Nothing left to do on the next tick: no second actor run.
    stubFetch();
    expect(await saveMissingVideoFiles()).toEqual({ saved: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it('asks the downloader for the post links', async () => {
    await clientVideo();
    let sent: Record<string, unknown> = {};
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (String(input).includes('/acts/')) {
        sent = JSON.parse(String(init?.body));
        return Response.json([]);
      }
      return new Response('x', { status: 500 });
    });
    await saveMissingVideoFiles();
    expect(sent).toEqual({ startUrls: ['https://www.tiktok.com/@fx.files111/video/111'], storageType: 'apify' });
  });

  it('adds the creator handle to bare video links, which the actor rejects', async () => {
    await clientVideo('222', { url: 'https://www.tiktok.com/video/222', canonicalUrl: 'https://www.tiktok.com/video/222' });
    let sent: Record<string, unknown> = {};
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (String(input).includes('/acts/')) {
        sent = JSON.parse(String(init?.body));
        return Response.json([]);
      }
      return new Response('x', { status: 500 });
    });
    await saveMissingVideoFiles();
    expect(sent.startUrls).toEqual(['https://www.tiktok.com/@fx.files222/video/222']);
  });

  it("passes on the downloader's own error", async () => {
    const v = await clientVideo();
    stubFetch({ items: [dl('111', null, { error: 'Video unavailable' })] });
    expect(await saveMissingVideoFiles()).toEqual({ saved: 0, failed: 1 });
    expect((await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } })).fileError).toMatch(/Video unavailable/);
  });

  it('never downloads videos that are not tracked for a campaign', async () => {
    const v = await clientVideo();
    await prisma.trackedVideo.update({ where: { id: v.id }, data: { campaignId: null } });
    stubFetch({ items: [dl('111', MEDIA)] });
    expect(await saveMissingVideoFiles()).toEqual({ saved: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it('sends the Apify token to api.apify.com only', async () => {
    await clientVideo();
    stubFetch({ items: [dl('111', 'https://cdn.example.test/v.mp4')] });
    await saveMissingVideoFiles();
    const media = calls.find((c) => c.url.startsWith('https://cdn.example.test/'))!;
    expect(media.auth).toBeNull();
    expect(calls.find((c) => c.url.includes('/acts/'))!.auth).toBe('Bearer test-token');
  });

  it('records a failure and gives up after a few attempts', async () => {
    const v = await clientVideo();
    for (let i = 0; i < MAX_FILE_ATTEMPTS; i++) {
      stubFetch({ items: [dl('111', null)] });
      expect(await saveMissingVideoFiles()).toEqual({ saved: 0, failed: 1 });
    }
    const after = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.fileKey).toBeNull();
    expect(after.fileAttempts).toBe(MAX_FILE_ATTEMPTS);
    expect(after.fileError).toMatch(/No video file/);
    expect(fileStatus(after)).toBe('failed');
    stubFetch();
    await saveMissingVideoFiles();
    expect(calls).toHaveLength(0);
  });

  it('refuses files that are not video or too large', async () => {
    const v = await clientVideo();
    stubFetch({ items: [dl('111', MEDIA)], media: () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) });
    await saveMissingVideoFiles();
    expect((await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } })).fileError).toMatch(/Not a video/);
    stubFetch({ items: [dl('111', MEDIA)], media: () => new Response('x', { headers: { 'content-type': 'video/mp4', 'content-length': String(400 * 1024 * 1024) } }) });
    await saveMissingVideoFiles();
    expect((await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } })).fileError).toMatch(/300 MB/);
    expect(store.files.size).toBe(0);
  });

  it('counts the actor run against the lookup caps', async () => {
    await clientVideo();
    stubFetch({ actorStatus: 502 });
    expect(await saveMissingVideoFiles()).toEqual({ saved: 0, failed: 1 });
    expect(await prisma.refreshJob.count({ where: { usedActor: true, trigger: 'download' } })).toBe(1);
  });

  it('ignores the hourly cap and does not use it up, but respects the monthly cap', async () => {
    await clientVideo();
    process.env.APIFY_MAX_RUNS_PER_HOUR = '0';
    try {
      stubFetch({ items: [dl('111', MEDIA)] });
      expect(await saveMissingVideoFiles()).toEqual({ saved: 1, failed: 0 });
    } finally {
      delete process.env.APIFY_MAX_RUNS_PER_HOUR;
    }
    // The download run does not count toward the hourly cap for profile lookups.
    process.env.APIFY_MAX_RUNS_PER_HOUR = '1';
    try {
      await expect(checkLimits()).resolves.toBeUndefined();
    } finally {
      delete process.env.APIFY_MAX_RUNS_PER_HOUR;
    }
    await clientVideo('333');
    process.env.APIFY_MONTHLY_RUN_CAP = '1';
    try {
      stubFetch();
      expect((await saveMissingVideoFiles()).skipped).toBe('limit');
      expect(calls).toHaveLength(0);
    } finally {
      delete process.env.APIFY_MONTHLY_RUN_CAP;
    }
  });

  it('does nothing without storage', async () => {
    await clientVideo();
    setStoreForTests(null);
    stubFetch();
    expect((await saveMissingVideoFiles()).skipped).toBe('no storage');
    expect(calls).toHaveLength(0);
  });

  it('serves a signed link to signed-in users and removes the file with the video', async () => {
    const v = await clientVideo('222', { fileKey: 'videos/222.mp4' });
    store.files.set('videos/222.mp4', new Uint8Array([9]));
    expect((await fileGET(req(`/api/videos/${v.id}/file`), ctx(v.id))).status).toBe(401);
    const { cookie } = await makeUser();
    const res = await fileGET(req(`/api/videos/${v.id}/file`, { cookie }), ctx(v.id));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://bucket.example.test/videos/222.mp4?sig=1');
    const del = await videoDELETE(req(`/api/videos/${v.id}`, { method: 'DELETE', cookie }), ctx(v.id));
    expect(del.status).toBe(200);
    expect(store.removed).toEqual(['videos/222.mp4']);
  });
});
