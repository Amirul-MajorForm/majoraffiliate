import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { hashPassword, verifyPassword, login, issueUserToken, consumeUserToken, userFromToken } from '@/lib/auth';
import { proxy } from '@/proxy';
import { resetDb, makeUser, req, ctx, makeAffiliate } from './helpers';

import * as loginRoute from '@/app/api/auth/login/route';
import * as affiliates from '@/app/api/affiliates/route';
import * as affiliate from '@/app/api/affiliates/[id]/route';
import * as blacklist from '@/app/api/affiliates/[id]/blacklist/route';
import * as contacts from '@/app/api/affiliates/[id]/contacts/route';
import * as imports from '@/app/api/imports/route';
import * as importApply from '@/app/api/imports/[id]/apply/route';
import * as users from '@/app/api/users/route';
import * as userOne from '@/app/api/users/[id]/route';
import * as videos from '@/app/api/videos/route';
import * as engagements from '@/app/api/engagements/route';
import * as cron from '@/app/api/cron/refresh/route';

beforeEach(resetDb);

describe('passwords and sessions', () => {
  it('hashes with a salt and verifies', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).not.toBe(b);
    expect(a).not.toContain('correct');
    expect(await verifyPassword('correct horse battery', a)).toBe(true);
    expect(await verifyPassword('wrong', a)).toBe(false);
    expect(await verifyPassword('x', null)).toBe(false);
  });

  it('sets an HttpOnly session cookie on login and stores only a hash of the token', async () => {
    const { user, password } = await makeUser('MEMBER');
    const res = await loginRoute.POST(req('/api/auth/login', { body: { email: user.email, password } }), undefined as never);
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/mf_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = cookie.match(/mf_session=([^;]+)/)![1];
    expect(await prisma.session.findUnique({ where: { id: token } })).toBeNull();
    expect((await userFromToken(token))?.id).toBe(user.id);
  });

  it('throttles repeated failures for one email', async () => {
    const { user } = await makeUser('MEMBER');
    for (let i = 0; i < 5; i++) expect((await login(user.email, 'nope', '10.0.0.1')).ok).toBe(false);
    const r = await login(user.email, 'correct horse battery', '10.0.0.1');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status).toBe(429);
  });

  it('refuses deactivated users', async () => {
    const { user, password } = await makeUser('MEMBER');
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect((await login(user.email, password, '10.0.0.2')).ok).toBe(false);
  });

  it('invite links work once and sign out old sessions on reset', async () => {
    const { user, cookie } = await makeUser('MEMBER');
    const { token } = await issueUserToken(user.id, 'RESET');
    expect((await consumeUserToken(token, 'short')).ok).toBe(false);
    expect((await consumeUserToken(token, 'a brand new passphrase')).ok).toBe(true);
    expect((await consumeUserToken(token, 'a brand new passphrase')).ok).toBe(false);
    expect(await userFromToken(cookie.split('=')[1])).toBeNull();
  });
});

describe('route protection', () => {
  it('redirects signed-out page requests to the login page', () => {
    const res = proxy(new NextRequest('http://localhost:3000/affiliates?view=list'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/login?next=%2Faffiliates%3Fview%3Dlist');
    const ok = proxy(new NextRequest('http://localhost:3000/affiliates', { headers: { cookie: 'mf_session=abc' } }));
    expect(ok.headers.get('location')).toBeNull();
  });

  it('answers 401 on every API route without a session', async () => {
    const id = 'x';
    const calls: Promise<Response>[] = [
      affiliates.GET(req('/api/affiliates'), undefined as never),
      affiliates.POST(req('/api/affiliates', { body: { input: 'a' } }), undefined as never),
      affiliate.GET(req(`/api/affiliates/${id}`), ctx(id)),
      affiliate.PATCH(req(`/api/affiliates/${id}`, { method: 'PATCH', body: {} }), ctx(id)),
      blacklist.POST(req(`/api/affiliates/${id}/blacklist`, { body: { action: 'ADD', reason: 'abc' } }), ctx(id)),
      contacts.GET(req(`/api/affiliates/${id}/contacts`), ctx(id)),
      videos.POST(req('/api/videos', { body: { text: '' } }), undefined as never),
      engagements.POST(req('/api/engagements', { body: {} }), undefined as never),
      users.GET(req('/api/users'), undefined as never),
      importApply.POST(req(`/api/imports/${id}/apply`, { method: 'POST' }), ctx(id)),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
  });

  it('answers 401 for a forged or expired session cookie', async () => {
    const res = await affiliates.GET(req('/api/affiliates', { cookie: 'mf_session=forged' }), undefined as never);
    expect(res.status).toBe(401);
  });

  it('keeps admin routes away from members', async () => {
    const { cookie } = await makeUser('MEMBER');
    const a = await makeAffiliate('some.creator');
    const fd = new FormData();
    const calls: Promise<Response>[] = [
      users.GET(req('/api/users', { cookie }), undefined as never),
      users.POST(req('/api/users', { cookie, body: { email: 'x@example.test', name: 'X', role: 'ADMIN' } }), undefined as never),
      userOne.PATCH(req('/api/users/x', { cookie, method: 'PATCH', body: { role: 'ADMIN' } }), ctx('x')),
      contacts.GET(req(`/api/affiliates/${a.id}/contacts`, { cookie }), ctx(a.id)),
      contacts.DELETE(req(`/api/affiliates/${a.id}/contacts`, { cookie, method: 'DELETE' }), ctx(a.id)),
      imports.POST(new Request('http://localhost:3000/api/imports', { method: 'POST', headers: { cookie }, body: fd }), undefined as never),
      importApply.POST(req('/api/imports/x/apply', { cookie, method: 'POST' }), ctx('x')),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
  });

  it('blocks cross-site writes', async () => {
    const { cookie } = await makeUser('MEMBER');
    const res = await affiliates.POST(req('/api/affiliates', { cookie, body: { input: 'a' }, headers: { origin: 'https://evil.example' } }), undefined as never);
    expect(res.status).toBe(403);
  });

  it('protects the cron endpoint with its own secret', async () => {
    const res = await cron.POST(req('/api/cron/refresh', { method: 'POST', headers: { 'x-cron-secret': 'wrong' } }), undefined as never);
    expect([401, 403, 503]).toContain(res.status);
  });

  it('an admin cannot lock themselves out', async () => {
    const { user, cookie } = await makeUser('ADMIN');
    const res = await userOne.PATCH(req(`/api/users/${user.id}`, { cookie, method: 'PATCH', body: { role: 'MEMBER' } }), ctx(user.id));
    expect(res.status).toBe(400);
  });
});
