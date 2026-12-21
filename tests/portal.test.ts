import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { demoPortal, portalForShare, shareCanSee, summarise } from '@/lib/portal';
import { GET as sharesGET, POST as sharesPOST } from '@/app/api/clients/[id]/shares/route';
import { DELETE as shareDELETE } from '@/app/api/shares/[id]/route';
import { GET as demoGET, POST as demoPOST } from '@/app/api/shares/route';
import { maskText } from '@/components/mask';
import { GET as fileGET } from '@/app/api/videos/[id]/file/route';
import { resetDb, makeUser, makeAffiliate, req, ctx } from './helpers';

beforeEach(async () => {
  await resetDb();
  process.env.REQUIRE_LOGIN = 'true';
});
const before = process.env.REQUIRE_LOGIN;
afterAll(() => {
  if (before === undefined) delete process.env.REQUIRE_LOGIN;
  else process.env.REQUIRE_LOGIN = before;
});

async function fixture() {
  const a = await makeAffiliate('fx.portal');
  const mine = await prisma.client.create({ data: { name: 'Fixture Portal' } });
  const other = await prisma.client.create({ data: { name: 'Fixture Elsewhere' } });
  const k1 = await prisma.campaign.create({ data: { name: 'Spring', clientId: mine.id } });
  const k2 = await prisma.campaign.create({ data: { name: 'Empty', clientId: mine.id } });
  const kx = await prisma.campaign.create({ data: { name: 'Theirs', clientId: other.id } });
  const ok = await prisma.trackedVideo.create({ data: { dedupeKey: 'v:1', videoId: '1', url: 'https://www.tiktok.com/@fx.portal/video/1', state: 'OK', affiliateId: a.id, campaignId: k1.id, views: 1000n, likes: 80, comments: 10, shares: 10, fileKey: 'videos/1.mp4' } });
  const gone = await prisma.trackedVideo.create({ data: { dedupeKey: 'v:2', videoId: '2', url: 'https://www.tiktok.com/@fx.portal/video/2', state: 'UNAVAILABLE', affiliateId: a.id, campaignId: k1.id } });
  const theirs = await prisma.trackedVideo.create({ data: { dedupeKey: 'v:3', videoId: '3', url: 'https://www.tiktok.com/@fx.portal/video/3', state: 'OK', affiliateId: a.id, campaignId: kx.id } });
  return { mine, other, k1, k2, ok, gone, theirs };
}

describe('client links', () => {
  it('admins make, list and switch off links; members cannot', async () => {
    const { mine } = await fixture();
    const admin = await makeUser('ADMIN');
    const member = await makeUser('MEMBER', 'another long password');
    expect((await sharesPOST(req(`/api/clients/${mine.id}/shares`, { cookie: member.cookie, body: {} }), ctx(mine.id))).status).toBe(403);
    const made = await sharesPOST(req(`/api/clients/${mine.id}/shares`, { cookie: admin.cookie, body: { label: 'Brand team' } }), ctx(mine.id));
    expect(made.status).toBe(201);
    const { shares } = await (await sharesGET(req(`/api/clients/${mine.id}/shares`, { cookie: admin.cookie }), ctx(mine.id))).json();
    expect(shares).toHaveLength(1);
    expect(shares[0].label).toBe('Brand team');
    expect(shares[0].token.length).toBeGreaterThan(20);
    expect(await portalForShare(shares[0].token)).not.toBeNull();
    expect((await shareDELETE(req(`/api/shares/${shares[0].id}`, { method: 'DELETE', cookie: admin.cookie }), ctx(shares[0].id))).status).toBe(200);
    expect(await portalForShare(shares[0].token)).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: { in: ['share.create', 'share.revoke'] } } })).toBe(2);
  });

  it("shows only this client's live videos and no personal details", async () => {
    const { mine, k1, ok } = await fixture();
    const s = await prisma.clientShare.create({ data: { clientId: mine.id, token: 'fixture-token-aaaaaaaaaaaaaaaa' } });
    const p = (await portalForShare(s.token))!;
    expect(p.clientName).toBe('Fixture Portal');
    expect(p.campaigns).toEqual([{ id: k1.id, name: 'Spring', videos: 1 }]); // the empty campaign stays hidden
    expect(p.videos.map((v) => v.id)).toEqual([ok.id]);
    expect(p.stats).toMatchObject({ videos: 1, creators: 1, views: 1000, likes: 80, shares: 10 });
    expect(p.stats.er).toBeCloseTo(10);
    expect(p.creators).toEqual([{ handle: 'fx.portal', videos: 1, views: 1000, er: 10 }]);
    const text = JSON.stringify(p);
    expect(text).not.toMatch(/whatsapp|address|notes/i);
    expect((await prisma.clientShare.findUniqueOrThrow({ where: { id: s.id } })).viewCount).toBe(1);
    expect(await portalForShare('not-a-real-token')).toBeNull();
  });

  it('a link opens its own client videos only', async () => {
    const { mine, ok, gone, theirs } = await fixture();
    const s = await prisma.clientShare.create({ data: { clientId: mine.id, token: 'fixture-token-bbbbbbbbbbbbbbbb' } });
    expect(await shareCanSee(s.token, ok.id)).toBe(true);
    expect(await shareCanSee(s.token, gone.id)).toBe(false);
    expect(await shareCanSee(s.token, theirs.id)).toBe(false);
    expect(await shareCanSee('demo', ok.id)).toBe(false);
    // Without the token and without a session the file is refused; a wrong token reads as not found.
    expect((await fileGET(req(`/api/videos/${ok.id}/file`), ctx(ok.id))).status).toBe(401);
    expect((await fileGET(req(`/api/videos/${theirs.id}/file?s=${s.token}`), ctx(theirs.id))).status).toBe(404);
  });
});

describe('demo client view', () => {
  it('is made up, stable between visits and filters by campaign', () => {
    const a = demoPortal();
    const b = demoPortal();
    expect(a.demo).toBe(true);
    expect(a.stats).toEqual(b.stats);
    expect(a.videos.every((v) => v.demo && !v.url && v.coverUrl?.startsWith('data:image/svg+xml'))).toBe(true);
    const one = demoPortal(a.campaigns[0].id);
    expect(one.videos).toHaveLength(a.campaigns[0].videos);
    expect(one.stats.views).toBeLessThan(a.stats.views);
  });

  it('summarise leaves videos without full counts out of the engagement rate', () => {
    const { stats } = summarise([
      { handle: 'a', views: 100, likes: 10, comments: 0, shares: 0 },
      { handle: 'a', views: 500, likes: null, comments: null, shares: null },
    ]);
    expect(stats.views).toBe(600);
    expect(stats.er).toBeCloseTo(10);
    expect(stats.erVideos).toBe(1);
  });
});

describe('demo links from real clients', () => {
  it('shows several clients under a made-up name and opens only their videos', async () => {
    const { mine, other, ok, theirs } = await fixture();
    const third = await prisma.client.create({ data: { name: 'Fixture Third' } });
    const k3 = await prisma.campaign.create({ data: { name: 'Hidden', clientId: third.id } });
    const hidden = await prisma.trackedVideo.create({ data: { dedupeKey: 'v:9', videoId: '9', url: 'https://www.tiktok.com/@x/video/9', state: 'OK', campaignId: k3.id } });
    const admin = await makeUser('ADMIN');
    expect((await demoPOST(req('/api/shares', { cookie: admin.cookie, body: { clientIds: [] } }), undefined as never)).status).toBe(400);
    const made = await demoPOST(req('/api/shares', { cookie: admin.cookie, body: { title: 'Pitch Co', clientIds: [mine.id, other.id] } }), undefined as never);
    expect(made.status).toBe(201);
    const { shares } = await (await demoGET(req('/api/shares', { cookie: admin.cookie }), undefined as never)).json();
    expect(shares).toHaveLength(1);
    const token = shares[0].token;
    const p = (await portalForShare(token))!;
    expect(p.clientName).toBe('Pitch Co');
    expect(p.brandNames.sort()).toEqual(['Fixture Elsewhere', 'Fixture Portal']);
    expect(p.videos.map((v) => v.id).sort()).toEqual([ok.id, theirs.id].sort());
    expect(p.campaigns.map((k) => k.name).sort()).toEqual(['Spring', 'Theirs']);
    expect(await shareCanSee(token, theirs.id)).toBe(true);
    expect(await shareCanSee(token, hidden.id)).toBe(false);
    // Client links of a single client don't list demo links, and the reverse.
    const clientList = await (await sharesGET(req(`/api/clients/${mine.id}/shares`, { cookie: admin.cookie }), ctx(mine.id))).json();
    expect(clientList.shares).toHaveLength(0);
  });

  it('hides brand names, including hashtags and the first word', () => {
    const names = ['Blackmores Singapore', 'Mentholatum'];
    expect(maskText('Loving #blackmoressingapore and Blackmores vitamins', names)).toBe('Loving #xxxxxxxxxxxxxxxxxxx and xxxxxxxxxx vitamins');
    expect(maskText('MENTHOLATUM lip care', names)).toBe('xxxxxxxxxxx lip care');
    expect(maskText('nothing here', names)).toBe('nothing here');
    expect(maskText('Blackmores', undefined)).toBe('Blackmores');
  });
});
