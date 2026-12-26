import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { canDecide, clientStage } from '@/lib/client-review';
import { portalForShare } from '@/lib/portal';
import { mergeAffiliates } from '@/lib/affiliates';
import { newField } from '@/lib/forms-shared';
import { ctx, makeAffiliate, makeUser, req, resetDb } from './helpers';

vi.mock('@/lib/jobs', async (orig) => ({ ...(await orig<typeof import('@/lib/jobs')>()), kick: vi.fn() }));
import { POST as review } from '@/app/api/client-review/route';
import { POST as decide } from '@/app/api/c/[token]/decisions/route';
import { POST as submit } from '@/app/api/f/[token]/route';
import { GET as avatar } from '@/app/api/affiliates/[id]/avatar/route';

const TOKEN = 'fixture-token-aaaaaaaaaaaaaaaa';
let cookie: string;
const send = (body: object, c = cookie) => review(req('/api/client-review', { cookie: c, body }), undefined as never);
const answer = (body: object, token = TOKEN) => decide(req(`/api/c/${token}/decisions`, { body }), { params: Promise.resolve({ token }) });

async function fixture(extra: object = {}) {
  const client = await prisma.client.create({ data: { name: 'Review Client' } });
  const campaign = await prisma.campaign.create({ data: { name: 'Launch', clientId: client.id } });
  const a = await makeAffiliate('fx.review', { followers: 1200, displayName: 'Fixture Person', notes: 'team only note', avatarUrl: 'https://example.test/a.jpg' });
  const e = await prisma.engagement.create({ data: { campaignId: campaign.id, affiliateId: a.id, notes: 'team only note', ...extra } });
  await prisma.clientShare.create({ data: { clientId: client.id, token: TOKEN, label: 'Brand team' } });
  return { client, campaign, a, e };
}
const read = (id: string) => prisma.engagement.findUniqueOrThrow({ where: { id } });

beforeEach(async () => { await resetDb(); ({ cookie } = await makeUser('MEMBER')); });

describe('client approval', () => {
  it('reads each step for the client', () => {
    expect(clientStage({ status: 'SHORTLISTED', decision: null }).label).toBe('Waiting for approval');
    expect(clientStage({ status: 'ARRANGE_DELIVERY', decision: 'APPROVED' }).label).toBe('Arrange for delivery');
    expect(clientStage({ status: 'SHORTLISTED', decision: 'NOT_APPROVED' }).label).toBe('Not approved');
    expect(clientStage({ status: 'CONTENT_POSTED', decision: null }).label).toBe('Content posted');
    expect(canDecide('PENDING_CONTENT', 'APPROVED')).toBe(false);
  });

  it('shows a creator to the client only once sent, without personal details or team notes', async () => {
    const { e, campaign, a } = await fixture();
    expect((await send({ share: true, engagementIds: [e.id] }, '')).status).toBe(401);
    expect((await portalForShare(TOKEN))!.talent).toEqual([]);
    const photo = () => avatar(req(`/api/affiliates/${a.id}/avatar?s=${TOKEN}`), ctx(a.id));
    expect((await photo()).status).toBe(404);
    expect((await answer({ id: e.id, decision: 'APPROVED' })).status).toBe(404);

    expect(await (await send({ share: true, engagementIds: [e.id] })).json()).toMatchObject({ count: 1, skipped: [], clients: [{ hasLink: true }] });
    const p = (await portalForShare(TOKEN))!;
    expect(p.talent).toMatchObject([{ id: e.id, handle: 'fx.review', followers: 1200, status: 'SHORTLISTED', decision: null, campaign: 'Launch' }]);
    expect(p.campaigns).toEqual([{ id: campaign.id, name: 'Launch', videos: 0 }]);
    expect(JSON.stringify(p)).not.toMatch(/team only note|Fixture Person/);
    expect((await photo()).status).toBe(302);

    await send({ share: false, engagementIds: [e.id] });
    expect((await portalForShare(TOKEN))!.talent).toEqual([]);
    expect((await photo()).status).toBe(404);
  });

  it('moves an approved creator to delivery, lets the client change it, and locks once content is under way', async () => {
    const { e } = await fixture({ clientSharedAt: new Date(), approval: 'PENDING' });
    expect((await answer({ id: e.id, decision: 'APPROVED' })).status).toBe(200);
    expect(await read(e.id)).toMatchObject({ clientDecision: 'APPROVED', status: 'ARRANGE_DELIVERY', clientDecidedVia: 'Brand team', approval: 'PENDING' });
    expect((await answer({ id: e.id, decision: 'NOT_APPROVED', note: 'Not a fit' })).status).toBe(200);
    expect(await read(e.id)).toMatchObject({ clientDecision: 'NOT_APPROVED', status: 'SHORTLISTED', clientNote: 'Not a fit' });
    await prisma.engagement.update({ where: { id: e.id }, data: { status: 'PENDING_CONTENT' } });
    expect((await answer({ id: e.id, decision: 'APPROVED' })).status).toBe(409);
    expect((await answer({ id: e.id, decision: 'PENDING' })).status).toBe(400);
  });

  it("refuses other clients' links, demo links and switched-off links", async () => {
    const { e, client } = await fixture({ clientSharedAt: new Date() });
    const other = await prisma.client.create({ data: { name: 'Other' } });
    await prisma.clientShare.createMany({ data: [{ clientId: other.id, token: 'other-token' }, { clientIds: [client.id], title: 'Sample', token: 'demo-token' }, { clientId: client.id, token: 'off-token', revokedAt: new Date() }] });
    for (const t of ['other-token', 'demo-token', 'off-token', 'demo', 'nope']) expect((await answer({ id: e.id, decision: 'APPROVED' }, t)).status).toBe(404);
    expect((await portalForShare('demo-token'))!.talent).toEqual([]);
    expect((await read(e.id)).clientDecision).toBeNull();
  });

  it('does not send creators who are blacklisted or declined by the team, and drops ones blacklisted later', async () => {
    const { e, a } = await fixture({ approval: 'NOT_APPROVED' });
    expect(await (await send({ share: true, engagementIds: [e.id] })).json()).toMatchObject({ count: 0, skipped: [{ handle: 'fx.review' }] });
    await prisma.engagement.update({ where: { id: e.id }, data: { approval: null, clientSharedAt: new Date() } });
    await prisma.affiliate.update({ where: { id: a.id }, data: { isBlacklisted: true } });
    expect((await portalForShare(TOKEN))!.talent).toEqual([]);
    expect((await answer({ id: e.id, decision: 'APPROVED' })).status).toBe(404);
    await prisma.engagement.update({ where: { id: e.id }, data: { clientSharedAt: null } });
    expect(await (await send({ share: true, engagementIds: [e.id] })).json()).toMatchObject({ count: 0, skipped: [{ reason: 'blacklisted' }] });
  });

  it('sends form responses: own campaign, client only, and no client', async () => {
    const { client, campaign } = await fixture();
    const fields = [newField('handle', 'h')] as object[];
    for (const [token, extra] of [['f1', { clientId: client.id, campaignId: campaign.id }], ['f2', { clientId: client.id }], ['f3', {}]] as const) {
      await prisma.form.create({ data: { token, title: token, fields, ...extra } });
      expect((await submit(req(`/api/f/${token}`, { body: { answers: { h: `fx.${token}` } } }), { params: Promise.resolve({ token }) })).status).toBe(200);
    }
    const ids = (await prisma.formResponse.findMany({ orderBy: { handle: 'asc' } })).map((r) => r.id);
    expect(await (await send({ share: true, responseIds: ids })).json()).toMatchObject({ count: 2, skipped: [{ handle: 'fx.f3' }] });
    expect((await portalForShare(TOKEN))!.talent.map((t) => `${t.handle} ${t.campaign}`).sort()).toEqual(['fx.f1 Launch', 'fx.f2 General']);
    expect(await (await send({ share: true, responseIds: [ids[2]], campaignId: campaign.id })).json()).toMatchObject({ count: 1, skipped: [] });
    expect(await prisma.formResponse.findUnique({ where: { id: ids[2] }, include: { engagement: true } })).toMatchObject({ engagement: { campaignId: campaign.id } });
    expect(await (await send({ share: false, responseIds: ids })).json()).toMatchObject({ count: 3 });
    expect((await portalForShare(TOKEN))!.talent).toEqual([]);
  });

  it("keeps the client's answer when two profiles are merged", async () => {
    const { e, a, campaign } = await fixture({ clientSharedAt: new Date(), clientDecision: 'APPROVED' });
    const keep = await makeAffiliate('fx.keep');
    const kept = await prisma.engagement.create({ data: { campaignId: campaign.id, affiliateId: keep.id } });
    await mergeAffiliates(keep.id, a.id);
    expect(await prisma.engagement.findUnique({ where: { id: e.id } })).toBeNull();
    expect((await read(kept.id)).clientDecision).toBe('APPROVED');
  });
});
