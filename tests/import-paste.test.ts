import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { applyPlan } from '@/lib/import';
import type { Plan } from '@/lib/import';
import { POST as pastePOST } from '@/app/api/imports/paste/route';
import { resetDb, makeUser, req } from './helpers';

beforeEach(async () => {
  await resetDb();
});

// Made-up sign-up form rows, laid out like a Google Form responses tab.
const HEADER = ['Timestamp', 'Name', 'TikTok Handle (without @)', 'Whatsapp Number', 'Address For Sample Delivery', 'Products', 'Link', 'Affiliate Status', 'Reason'];
const ROWS = [
  HEADER,
  ['01/09/2026 10:00:00', 'Fixture Person', 'FX.Paste.One', '90000001', 'Fixture Street 1', 'Lip balm', { text: 'profile', href: 'https://www.tiktok.com/@fx.paste.one' }, 'Approved', ''],
  ['01/09/2026 11:00:00', 'Fixture Two', 'fx.paste.two', '90000002', 'Fixture Street 2', 'Lip balm', 'https://www.tiktok.com/@fx.paste.two', 'Not Approved', 'low views'],
];

async function paste(cookie: string, rows: unknown, extra: Record<string, unknown> = {}) {
  return pastePOST(req('/api/imports/paste', { method: 'POST', cookie, body: { clientName: 'Fixture Paste Co', sheetName: 'Tele Blast -Sept', includePersonal: false, rows, ...extra } }), undefined as never);
}

describe('pasting rows from Google Sheets', () => {
  it('previews a sign-up tab like a workbook, and pasting it again updates instead of duplicating', async () => {
    const { cookie, user } = await makeUser('ADMIN');
    const res = await paste(cookie, ROWS);
    expect(res.status).toBe(200);
    const { id, sameFileAppliedAt } = await res.json();
    expect(sameFileAppliedAt).toBeNull();
    const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id } });
    const plan = batch.plan as unknown as Plan;
    expect(batch.filename).toBe('Pasted: Tele Blast -Sept');
    expect(plan.sheets[0]).toMatchObject({ name: 'Tele Blast -Sept', kind: 'recruitment', rows: 2 });
    expect(plan.rows.map((r) => r.handle).sort()).toEqual(['fx.paste.one', 'fx.paste.two']);
    expect(JSON.stringify(plan)).not.toContain('90000001'); // personal details left out when unticked
    await applyPlan(id, user.id);
    expect(await prisma.recruitmentRecord.count()).toBe(2);

    const again = await (await paste(cookie, ROWS)).json();
    expect(again.sameFileAppliedAt).not.toBeNull();
    await applyPlan(again.id, user.id);
    expect(await prisma.recruitmentRecord.count()).toBe(2);
    expect(await prisma.affiliate.count()).toBe(2);
  });

  it('takes a plain column of handles or profile links', async () => {
    const { cookie } = await makeUser('ADMIN');
    const res = await paste(cookie, [['@fx.list.one'], ['https://www.tiktok.com/@fx.list.two?lang=en'], ['']]);
    expect(res.status).toBe(200);
    const { id, headerAdded } = await res.json();
    expect(headerAdded).toBe(true);
    const plan = (await prisma.importBatch.findUniqueOrThrow({ where: { id } })).plan as unknown as Plan;
    expect(plan.rows.map((r) => r.handle).sort()).toEqual(['fx.list.one', 'fx.list.two']);
  });

  it('says what to copy when there is no handle column, and needs an admin', async () => {
    const admin = await makeUser('ADMIN');
    const res = await paste(admin.cookie, [['Colour', 'Size'], ['red and blue', 'very large indeed']]);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/header row/);
    const member = await makeUser('MEMBER', 'another long password');
    process.env.REQUIRE_LOGIN = 'true';
    try {
      expect((await paste(member.cookie, ROWS)).status).toBe(403);
    } finally {
      delete process.env.REQUIRE_LOGIN;
    }
  });
});
