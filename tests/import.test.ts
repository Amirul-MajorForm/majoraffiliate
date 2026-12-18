import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { applyPlan, buildPlan, rowAction, SIGNUP_CAMPAIGN } from '@/lib/import';
import { moveImportToClient } from '@/lib/import-move';
import type { Prisma } from '@prisma/client';
import { resetDb, makeUser } from './helpers';
import { buildFixtureWorkbook, FIXTURE } from './fixtures/workbook';

beforeEach(resetDb);

async function runImport(userId: string, buf: Buffer, includePersonal = false, decisions: object = {}) {
  const { plan, fileHash } = await buildPlan(buf, { clientName: FIXTURE.client, includePersonal });
  const batch = await prisma.importBatch.create({ data: { filename: 'fixture.xlsx', fileHash, clientName: FIXTURE.client, includePersonal, plan: plan as unknown as Prisma.InputJsonValue, decisions: decisions as Prisma.InputJsonValue, createdById: userId } });
  return { plan, summary: await applyPlan(batch.id, userId), batchId: batch.id };
}

describe('workbook import', () => {
  it('reads both tab shapes, splits multi-link cells, and flags bad links', async () => {
    const { plan } = await buildPlan(await buildFixtureWorkbook(), { clientName: FIXTURE.client, includePersonal: false });
    expect(plan.sheets.map((s) => s.name)).toEqual([FIXTURE.recruitmentTab.trim(), FIXTURE.campaignTab]); // stray spaces in tab names are trimmed
    const alpha = plan.rows.find((r) => r.sheet === FIXTURE.campaignTab && r.row === 2)!;
    expect(alpha.videoLinks).toEqual(['https://www.tiktok.com/@fx.alpha/video/7400000000000000001', 'https://vt.tiktok.com/ZSfx0001/']);
    const delta = plan.rows.find((r) => r.handle === 'fx.delta')!;
    expect(delta.handleRaw.trim()).toBe('@FX.Delta');
    expect(delta.videoLinks).toEqual(['https://www.tiktok.com/@fx.delta/video/7400000000000000009']);
    const zeta = plan.rows.find((r) => r.handle === 'fx.zeta')!;
    expect(zeta.warnings.join(' ')).toMatch(/no link/i);
    expect(plan.similarCampaigns).toContainEqual(['Fixture Affiliate July', 'Fixture July Affiliate 2026']);
    const beta = plan.rows.find((r) => r.handle === 'fx.beta' && r.kind === 'recruitment')!;
    expect(beta.approval).toBe('NOT_APPROVED');
    expect(beta.canLivestream).toBe(false);
  });

  it('leaves personal details out unless asked, and keeps them admin-only when included', async () => {
    const { user } = await makeUser('ADMIN');
    const { plan } = await buildPlan(await buildFixtureWorkbook(), { clientName: FIXTURE.client, includePersonal: false });
    expect(JSON.stringify(plan)).not.toContain('Fixture Street');
    await runImport(user.id, await buildFixtureWorkbook(), false);
    expect(await prisma.restrictedContact.count()).toBe(0);
    await runImport(user.id, await buildFixtureWorkbook(), true);
    expect(await prisma.restrictedContact.count()).toBe(4); // every recruitment row has a name; two also have phone and address
    const stored = await prisma.importBatch.findMany();
    for (const b of stored) expect(JSON.stringify(b.plan)).not.toContain('Fixture Street');
  });

  it('is idempotent: importing the same workbook twice creates nothing new', async () => {
    const { user } = await makeUser('ADMIN');
    const first = await runImport(user.id, await buildFixtureWorkbook());
    expect(first.summary.affiliatesCreated).toBe(6);
    expect(first.summary.videosCreated).toBe(4); // alpha x2, epsilon, delta's handle-less link
    expect(first.summary.videosAlreadyTracked).toBe(1); // alpha's repeat row
    const counts = async () => ({
      affiliates: await prisma.affiliate.count(),
      engagements: await prisma.engagement.count(),
      videos: await prisma.trackedVideo.count(),
      recruitments: await prisma.recruitmentRecord.count(),
      campaigns: await prisma.campaign.count(),
      handles: await prisma.affiliateHandle.count(),
    });
    const before = await counts();
    const second = await runImport(user.id, await buildFixtureWorkbook());
    expect(await counts()).toEqual(before);
    expect(second.summary.affiliatesCreated).toBe(0);
    expect(second.summary.videosCreated).toBe(0);
    expect(second.summary.engagementsCreated).toBe(0);
    // Provenance: each run records which sheet row touched which record.
    const link = await prisma.importRowLink.findFirst({ where: { batchId: second.batchId, sheet: FIXTURE.campaignTab, row: 2, entityType: 'engagement' } });
    expect(link).not.toBeNull();
  });

  it('never overwrites a field someone edited by hand, and never moves status backwards', async () => {
    const { user } = await makeUser('ADMIN');
    await runImport(user.id, await buildFixtureWorkbook());
    const alpha = await prisma.affiliate.findUniqueOrThrow({ where: { handle: 'fx.alpha' } });
    const e = await prisma.engagement.findFirstOrThrow({ where: { affiliateId: alpha.id } });
    await prisma.engagement.update({ where: { id: e.id }, data: { notes: 'Hand-written note', manualFields: ['notes'] } });
    const beta = await prisma.affiliate.findUniqueOrThrow({ where: { handle: 'fx.beta' } });
    const be = await prisma.engagement.findFirstOrThrow({ where: { affiliateId: beta.id } });
    await prisma.engagement.update({ where: { id: be.id }, data: { status: 'CONTENT_POSTED' } });
    await prisma.affiliate.update({ where: { id: beta.id }, data: { canLivestream: true, manualFields: ['canLivestream'] } });
    await runImport(user.id, await buildFixtureWorkbook());
    expect((await prisma.engagement.findUniqueOrThrow({ where: { id: e.id } })).notes).toBe('Hand-written note');
    expect((await prisma.engagement.findUniqueOrThrow({ where: { id: be.id } })).status).toBe('CONTENT_POSTED');
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: beta.id } })).canLivestream).toBe(true);
  });

  it('a new link in an existing cell adds just that video', async () => {
    const { user } = await makeUser('ADMIN');
    await runImport(user.id, await buildFixtureWorkbook());
    const n = await prisma.trackedVideo.count();
    const s = await runImport(user.id, await buildFixtureWorkbook({ extraVideo: 'https://www.tiktok.com/@fx.epsilon/video/7400000000000000003' }));
    expect(s.summary.videosCreated).toBe(1);
    expect(await prisma.trackedVideo.count()).toBe(n + 1);
  });

  it('Not approved stays a recruitment decision and never blacklists', async () => {
    const { user } = await makeUser('ADMIN');
    await runImport(user.id, await buildFixtureWorkbook());
    const beta = await prisma.affiliate.findUniqueOrThrow({ where: { handle: 'fx.beta' }, include: { recruitments: true } });
    expect(beta.recruitments[0].approval).toBe('NOT_APPROVED');
    expect(beta.isBlacklisted).toBe(false);
    expect(await prisma.blacklistEvent.count()).toBe(0);
  });

  it('can merge look-alike campaign names on request', async () => {
    const { user } = await makeUser('ADMIN');
    await runImport(user.id, await buildFixtureWorkbook(), false, { mergeCampaigns: { 'Fixture Affiliate July': 'Fixture July Affiliate 2026' } });
    expect((await prisma.campaign.findMany({ where: { name: { not: SIGNUP_CAMPAIGN } } })).map((c) => c.name)).toEqual(['Fixture July Affiliate 2026']);
  });

  it('puts videos from sign-up rows under the client, in the General campaign', async () => {
    const { user } = await makeUser('ADMIN');
    await runImport(user.id, await buildFixtureWorkbook(), false);
    const v = await prisma.trackedVideo.findFirstOrThrow({ where: { videoId: '7400000000000000009' }, include: { campaign: { include: { client: true } }, engagement: true } });
    expect(v.campaign?.name).toBe(SIGNUP_CAMPAIGN);
    expect(v.campaign?.client.name).toBe(FIXTURE.client);
    expect(v.engagement?.status).toBe('CONTENT_POSTED');
  });

  it('waits for a decision on rows it cannot place', async () => {
    const { plan } = await buildPlan(await buildFixtureWorkbook(), { clientName: FIXTURE.client, includePersonal: false });
    const row = { ...plan.rows.find((r) => r.kind === 'campaign')!, campaign: null, needs: 'campaign' as const };
    expect(rowAction(row, {}).waiting).toBe(true);
    expect(rowAction(row, { rows: { [row.key]: { campaign: 'Chosen' } } })).toMatchObject({ apply: true, campaign: 'Chosen' });
  });
});

describe('monthly tracker tabs', () => {
  it('reads a Status + Posted Content tab as a campaign named after the tab', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('September');
    ws.addRow(['', '', '', '', 'Fixture product: 5 affiliates']);
    ws.addRow([]);
    ws.addRow(['Name', 'TikTok Handle (WITHOUT @)', 'Whatsapp Number', 'Address For Sample Delivery', 'Product To Be Sent', 'Product Code', 'Qty', 'Link', 'Status', 'Tracker Number', 'Posted Content']);
    ws.addRow(['Fixture One', 'fx.one', '', '', 'Fixture Essence', '', '', '', 'Content Posted', '', { text: 'video', hyperlink: 'https://www.tiktok.com/@fx.one/video/7400000000000000031?_r=1' }]);
    ws.addRow(['Fixture Two', 'fx.two', '', '', 'Fixture Essence', '', '', '', 'Delivered', '', '']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const { plan } = await buildPlan(buf, { clientName: FIXTURE.client, includePersonal: false });
    expect(plan.sheets[0].kind).toBe('campaign');
    const [one, two] = plan.rows;
    expect(one.campaign).toBe('September');
    expect(one.status).toBe('CONTENT_POSTED');
    expect(one.products).toEqual(['Fixture Essence']);
    expect(one.videoLinks).toEqual(['https://www.tiktok.com/@fx.one/video/7400000000000000031?_r=1']);
    expect(two.status).toBe('PENDING_CONTENT');
  });
});

describe('moving an import to another client', () => {
  it('moves what the import created and leaves the old client as it was', async () => {
    const { user } = await makeUser('ADMIN');
    const other = await prisma.client.create({ data: { name: FIXTURE.client } });
    const keep = await prisma.campaign.create({ data: { clientId: other.id, name: 'Older campaign' } });
    const { batchId } = await runImport(user.id, await buildFixtureWorkbook(), true);
    const moved = await moveImportToClient(batchId, 'Fixture Right Client', user.id);
    expect(moved.campaignsMoved).toBeGreaterThan(0);
    const right = await prisma.client.findUniqueOrThrow({ where: { name: 'Fixture Right Client' }, include: { campaigns: true, recruitments: true, products: true } });
    const left = await prisma.client.findUniqueOrThrow({ where: { id: other.id }, include: { campaigns: true, recruitments: true, products: true } });
    expect(left.campaigns.map((c) => c.id)).toEqual([keep.id]);
    expect(left.recruitments).toHaveLength(0);
    expect(left.products).toHaveLength(0);
    expect(right.recruitments.length).toBeGreaterThan(0);
    expect(right.recruitments.every((r) => r.sourceKey.startsWith(`${right.id}|`))).toBe(true);
    expect(await prisma.trackedVideo.count({ where: { campaign: { clientId: other.id } } })).toBe(0);
    expect((await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } })).clientName).toBe('Fixture Right Client');
    await expect(moveImportToClient(batchId, 'Fixture Right Client', user.id)).rejects.toThrow(/already under/);
  });
});
