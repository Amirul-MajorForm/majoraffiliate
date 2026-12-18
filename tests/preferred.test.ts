import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { affiliateWhere, parseFilters } from '@/lib/directory';
import { PATCH } from '@/app/api/affiliates/[id]/route';
import { resetDb, makeUser, makeAffiliate, req } from './helpers';

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  await resetDb();
});

describe('preferred creators', () => {
  it('marks, keeps the first date, filters and unmarks', async () => {
    const { cookie } = await makeUser();
    const a = await makeAffiliate('fx.pref');
    await makeAffiliate('fx.plain');

    let res = await PATCH(req(`/api/affiliates/${a.id}`, { method: 'PATCH', body: { preferred: true }, cookie }), params(a.id));
    expect(res.status).toBe(200);
    const first = (await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } })).preferredAt;
    expect(first).not.toBeNull();

    await PATCH(req(`/api/affiliates/${a.id}`, { method: 'PATCH', body: { preferred: true }, cookie }), params(a.id));
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } })).preferredAt).toEqual(first);
    expect(await prisma.auditLog.count({ where: { action: 'affiliate.preferred' } })).toBe(1);
    // Starring is not a manual edit of profile fields.
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } })).manualFields).toEqual([]);

    const rows = await prisma.affiliate.findMany({ where: affiliateWhere(parseFilters({ pref: 'only' })), select: { handle: true } });
    expect(rows.map((r) => r.handle)).toEqual(['fx.pref']);

    res = await PATCH(req(`/api/affiliates/${a.id}`, { method: 'PATCH', body: { preferred: false }, cookie }), params(a.id));
    expect(res.status).toBe(200);
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } })).preferredAt).toBeNull();
  });
});
