import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { affiliateWhere, parseFilters } from '@/lib/directory';
import { PATCH as videoPATCH } from '@/app/api/videos/[id]/route';
import { GET as campaignsGET } from '@/app/api/campaigns/route';
import { resetDb, makeUser, makeAffiliate, req } from './helpers';

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  await resetDb();
});

describe('clients without campaigns', () => {
  it('filtering by client includes creators who only signed up for it', async () => {
    const client = await prisma.client.create({ data: { name: 'Fixture Balm Co' } });
    const signed = await makeAffiliate('fx.signed');
    await makeAffiliate('fx.other');
    await prisma.recruitmentRecord.create({ data: { sourceKey: 'k1', affiliateId: signed.id, clientId: client.id, drive: 'Form', approval: 'APPROVED' } });
    const rows = await prisma.affiliate.findMany({ where: affiliateWhere(parseFilters({ client: client.id })), select: { handle: true } });
    expect(rows.map((r) => r.handle)).toEqual(['fx.signed']);
    // Narrowing to a campaign status still means campaign work only.
    const posted = await prisma.affiliate.findMany({ where: affiliateWhere(parseFilters({ client: client.id, progress: 'CONTENT_POSTED' })) });
    expect(posted).toHaveLength(0);
  });
});

describe('moving a video to another campaign', () => {
  it('changes the campaign and adds the creator to it as content posted', async () => {
    const { cookie } = await makeUser();
    const a = await makeAffiliate('fx.mover');
    const c1 = await prisma.client.create({ data: { name: 'Fixture One' } });
    const c2 = await prisma.client.create({ data: { name: 'Fixture Two' } });
    const k1 = await prisma.campaign.create({ data: { name: 'Old', clientId: c1.id } });
    const k2 = await prisma.campaign.create({ data: { name: 'New', clientId: c2.id } });
    const v = await prisma.trackedVideo.create({ data: { dedupeKey: 'v:5', videoId: '5', url: 'https://www.tiktok.com/@fx.mover/video/5', state: 'OK', affiliateId: a.id, campaignId: k1.id } });

    const list = await (await campaignsGET(req('/api/campaigns', { cookie }), undefined as never)).json();
    expect(list.clients.map((c: { name: string }) => c.name)).toEqual(['Fixture One', 'Fixture Two']);

    const res = await videoPATCH(req(`/api/videos/${v.id}`, { method: 'PATCH', cookie, body: { campaignId: k2.id } }), params(v.id));
    expect(res.status).toBe(200);
    const after = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.campaignId).toBe(k2.id);
    const e = await prisma.engagement.findUniqueOrThrow({ where: { campaignId_affiliateId: { campaignId: k2.id, affiliateId: a.id } } });
    expect(e.status).toBe('CONTENT_POSTED');
    expect(after.engagementId).toBe(e.id);
    expect(await prisma.auditLog.count({ where: { action: 'video.move', entityId: v.id } })).toBe(1);

    await videoPATCH(req(`/api/videos/${v.id}`, { method: 'PATCH', cookie, body: { campaignId: null } }), params(v.id));
    const out = await prisma.trackedVideo.findUniqueOrThrow({ where: { id: v.id } });
    expect(out.campaignId).toBeNull();
    expect(out.engagementId).toBeNull();

    expect((await videoPATCH(req(`/api/videos/${v.id}`, { method: 'PATCH', cookie, body: { campaignId: 'nope' } }), params(v.id))).status).toBe(404);
  });
});
