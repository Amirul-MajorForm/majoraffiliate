import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { resetDb, makeUser, req, ctx, makeAffiliate } from './helpers';
import * as blacklist from '@/app/api/affiliates/[id]/blacklist/route';
import * as engagements from '@/app/api/engagements/route';
import * as videos from '@/app/api/videos/route';
import { affiliateWhere, parseFilters } from '@/lib/directory';

beforeEach(resetDb);

async function campaign() {
  const c = await prisma.client.create({ data: { name: 'Fixture Client' } });
  return prisma.campaign.create({ data: { clientId: c.id, name: 'Fixture Campaign' } });
}

describe('blacklist', () => {
  it('members can blacklist and un-blacklist, with a reason, and every decision is kept', async () => {
    const { cookie, user } = await makeUser('MEMBER');
    const a = await makeAffiliate('bad.actor');
    const add = await blacklist.POST(req(`/api/affiliates/${a.id}/blacklist`, { cookie, body: { action: 'ADD', reason: 'Missed every deadline' } }), ctx(a.id));
    expect(add.status).toBe(200);
    let row = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ isBlacklisted: true, blacklistReason: 'Missed every deadline', blacklistedBy: user.name });
    expect(row.blacklistedAt).toBeInstanceOf(Date);

    const again = await blacklist.POST(req(`/api/affiliates/${a.id}/blacklist`, { cookie, body: { action: 'ADD', reason: 'twice' } }), ctx(a.id));
    expect(again.status).toBe(409);

    const remove = await blacklist.POST(req(`/api/affiliates/${a.id}/blacklist`, { cookie, body: { action: 'REMOVE', reason: 'Resolved with the client' } }), ctx(a.id));
    expect(remove.status).toBe(200);
    row = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.isBlacklisted).toBe(false);
    const events = await prisma.blacklistEvent.findMany({ where: { affiliateId: a.id }, orderBy: { createdAt: 'asc' } });
    expect(events.map((e) => e.action)).toEqual(['ADD', 'REMOVE']);
    expect(events.every((e) => e.userId === user.id)).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: a.id, action: { startsWith: 'blacklist' } } })).toBe(2);
  });

  it('needs a real reason', async () => {
    const { cookie } = await makeUser('MEMBER');
    const a = await makeAffiliate('no.reason');
    const res = await blacklist.POST(req(`/api/affiliates/${a.id}/blacklist`, { cookie, body: { action: 'ADD', reason: '  ' } }), ctx(a.id));
    expect(res.status).toBe(400);
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } })).isBlacklisted).toBe(false);
  });

  it('warns before a blacklisted creator joins a campaign, and records the override', async () => {
    const { cookie } = await makeUser('MEMBER');
    const k = await campaign();
    const a = await makeAffiliate('flagged', { isBlacklisted: true, blacklistReason: 'Fake followers' });
    const blocked = await engagements.POST(req('/api/engagements', { cookie, body: { campaignId: k.id, affiliateId: a.id } }), undefined as never);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error).toContain('Fake followers');
    const vids = await videos.POST(req('/api/videos', { cookie, body: { text: 'https://www.tiktok.com/@flagged/video/7400000000000000001', affiliateId: a.id, campaignId: k.id } }), undefined as never);
    expect(vids.status).toBe(409);
    const ok = await engagements.POST(req('/api/engagements', { cookie, body: { campaignId: k.id, affiliateId: a.id, overrideReason: 'Client asked for them by name' } }), undefined as never);
    expect(ok.status).toBe(200);
    const e = await prisma.engagement.findFirstOrThrow({ where: { affiliateId: a.id } });
    expect(e.blacklistOverrideReason).toBe('Client asked for them by name');
  });

  it('also checks creators matched only by the handle in a pasted video link', async () => {
    const { cookie } = await makeUser('MEMBER');
    const k = await campaign();
    await makeAffiliate('flagged.two', { isBlacklisted: true, blacklistReason: 'Rude to client' });
    const res = await videos.POST(req('/api/videos', { cookie, body: { text: 'https://www.tiktok.com/@flagged.two/video/7400000000000000002', campaignId: k.id } }), undefined as never);
    expect(res.status).toBe(409);
  });

  it('hides blacklisted creators from the directory unless asked', async () => {
    await makeAffiliate('good.one');
    await makeAffiliate('bad.one', { isBlacklisted: true, blacklistReason: 'x' });
    const handles = async (sp: Record<string, string>) => (await prisma.affiliate.findMany({ where: affiliateWhere(parseFilters(sp)), orderBy: { handle: 'asc' } })).map((a) => a.handle);
    expect(await handles({})).toEqual(['good.one']);
    expect(await handles({ bl: 'include' })).toEqual(['bad.one', 'good.one']);
    expect(await handles({ bl: 'only' })).toEqual(['bad.one']);
  });
});
