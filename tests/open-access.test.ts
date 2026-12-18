import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { proxy } from '@/proxy';
import { resetDb, req, ctx, makeAffiliate, makeUser } from './helpers';
import * as affiliates from '@/app/api/affiliates/route';
import * as blacklist from '@/app/api/affiliates/[id]/blacklist/route';
import * as contacts from '@/app/api/affiliates/[id]/contacts/route';
import * as users from '@/app/api/users/route';

beforeEach(async () => {
  await resetDb();
  delete process.env.REQUIRE_LOGIN; // login off: the default on a fresh deploy
});
afterEach(() => {
  process.env.REQUIRE_LOGIN = 'true';
});

describe('with login switched off', () => {
  it('lets anyone open pages and use the API', async () => {
    const res = proxy(new NextRequest('http://localhost:3000/affiliates'));
    expect(res.headers.get('location')).toBeNull();
    expect((await affiliates.GET(req('/api/affiliates'), undefined as never)).status).toBe(200);
    expect((await users.GET(req('/api/users'), undefined as never)).status).toBe(200);
  });

  it('shows personal details on request, and hides them again with HIDE_PERSONAL_DETAILS_WHEN_OPEN', async () => {
    const a = await makeAffiliate('private.person');
    await prisma.restrictedContact.create({ data: { sourceKey: 'k', affiliateId: a.id, whatsapp: '+00 0000', address: '1 Fixture Street' } });
    let res = await contacts.GET(req(`/api/affiliates/${a.id}/contacts`), ctx(a.id));
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain('Fixture Street');
    expect(await prisma.auditLog.count({ where: { action: 'contacts.view', entityId: a.id } })).toBe(1);
    process.env.HIDE_PERSONAL_DETAILS_WHEN_OPEN = 'true';
    try {
      res = await contacts.GET(req(`/api/affiliates/${a.id}/contacts`), ctx(a.id));
      expect(res.status).toBe(403);
      expect(JSON.stringify(await res.json())).not.toContain('Fixture Street');
      expect((await contacts.DELETE(req(`/api/affiliates/${a.id}/contacts`, { method: 'DELETE' }), ctx(a.id))).status).toBe(403);
    } finally {
      delete process.env.HIDE_PERSONAL_DETAILS_WHEN_OPEN;
    }
  });

  it('never puts personal details in the directory API', async () => {
    const a = await makeAffiliate('private.person');
    await prisma.restrictedContact.create({ data: { sourceKey: 'k', affiliateId: a.id, whatsapp: '+00 0000', address: '1 Fixture Street' } });
    const res = await affiliates.GET(req('/api/affiliates'), undefined as never);
    expect(JSON.stringify(await res.json())).not.toContain('Fixture Street');
  });

  it('a signed-in admin can still see personal details', async () => {
    const { cookie } = await makeUser('ADMIN');
    const a = await makeAffiliate('private.person');
    expect((await contacts.GET(req(`/api/affiliates/${a.id}/contacts`, { cookie }), ctx(a.id))).status).toBe(200);
  });

  it('asks for a name on blacklist decisions and records it', async () => {
    const a = await makeAffiliate('flag.me');
    const noName = await blacklist.POST(req(`/api/affiliates/${a.id}/blacklist`, { body: { action: 'ADD', reason: 'Missed deadlines' } }), ctx(a.id));
    expect(noName.status).toBe(400);
    const ok = await blacklist.POST(req(`/api/affiliates/${a.id}/blacklist`, { body: { action: 'ADD', reason: 'Missed deadlines', by: 'Fixture Person' } }), ctx(a.id));
    expect(ok.status).toBe(200);
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } })).blacklistedBy).toBe('Fixture Person');
  });

  it('still blocks cross-site writes', async () => {
    const res = await affiliates.POST(req('/api/affiliates', { body: { input: 'a' }, headers: { origin: 'https://evil.example' } }), undefined as never);
    expect(res.status).toBe(403);
  });
});
