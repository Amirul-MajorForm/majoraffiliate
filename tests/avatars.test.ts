import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { setStoreForTests, type Store } from '@/lib/storage';
import { saveMissingAvatars, MAX_AVATAR_ATTEMPTS } from '@/lib/avatars';
import { avatarSrc } from '@/lib/avatar-src';
import { GET as avatarGET } from '@/app/api/affiliates/[id]/avatar/route';
import { resetDb, makeUser, makeAffiliate, req, ctx } from './helpers';

class FakeStore implements Store {
  files = new Map<string, Uint8Array>();
  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array) { this.files.set(key, body as Uint8Array); }
  async signedUrl(key: string) { return `https://bucket.example.test/${key}?sig=1`; }
  async remove(key: string) { this.files.delete(key); }
}

const PHOTO = 'https://p16-sign-sg.tiktokcdn.com/avatar/fx1.jpeg?x-expires=1&x-signature=abc';
const PHOTO2 = 'https://p16-sign-sg.tiktokcdn.com/avatar/fx2.jpeg?x-expires=2&x-signature=def';
let store: FakeStore;
const ok = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } });

beforeEach(async () => {
  await resetDb();
  store = new FakeStore();
  setStoreForTests(store);
});
afterEach(() => {
  vi.restoreAllMocks();
  setStoreForTests(undefined);
});

describe('saved profile photos', () => {
  it('saves each photo once, again when the link changes, and serves the saved copy', async () => {
    const a = await makeAffiliate('fx.photo', { avatarUrl: PHOTO });
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    expect((await saveMissingAvatars()).saved).toBe(1);
    expect((await saveMissingAvatars()).saved).toBe(0); // nothing left to do
    expect(f).toHaveBeenCalledTimes(1);
    const saved = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(saved.avatarKey).toMatch(new RegExp(`^avatars/${a.id}-`));
    expect(store.files.has(saved.avatarKey!)).toBe(true);

    const { cookie } = await makeUser();
    const res = await avatarGET(req(`/api/affiliates/${a.id}/avatar`, { cookie }), ctx(a.id));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain(`bucket.example.test/${saved.avatarKey}`);

    // A profile refresh brings a new link: it's saved under a new key.
    await prisma.affiliate.update({ where: { id: a.id }, data: { avatarUrl: PHOTO2 } });
    expect((await saveMissingAvatars()).saved).toBe(1);
    const after = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(after.avatarKey).not.toBe(saved.avatarKey);
    expect(avatarSrc(after)).not.toBe(avatarSrc(saved));
  });

  it('gives up on an expired link after a few tries and moves the profile up for a refresh', async () => {
    const later = new Date(Date.now() + 30 * 864e5);
    const a = await makeAffiliate('fx.expired', { avatarUrl: PHOTO, nextRefreshAt: later });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('denied', { status: 403 }));
    for (let i = 0; i < MAX_AVATAR_ATTEMPTS; i++) await saveMissingAvatars();
    const row = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.avatarAttempts).toBe(MAX_AVATAR_ATTEMPTS);
    expect(row.avatarKey).toBeNull();
    expect(row.nextRefreshAt!.getTime()).toBeLessThan(later.getTime());
    expect((await saveMissingAvatars()).failed).toBe(0); // stops trying that link
    // A fresh link from the refresh gets new tries.
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    await prisma.affiliate.update({ where: { id: a.id }, data: { avatarUrl: PHOTO2 } });
    expect((await saveMissingAvatars()).saved).toBe(1);
  });

  it('skips links that are not on a TikTok image host', async () => {
    await makeAffiliate('fx.elsewhere', { avatarUrl: 'https://example.com/me.jpg' });
    const f = vi.spyOn(globalThis, 'fetch');
    expect((await saveMissingAvatars()).saved).toBe(0);
    expect(f).not.toHaveBeenCalled();
  });
});
