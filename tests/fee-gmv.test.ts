import { beforeEach, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { parseMoney } from '@/lib/format';
import { affiliateOrder, affiliateWhere, filtersToQuery, parseFilters } from '@/lib/directory';
import { portalForShare } from '@/lib/portal';
import { PATCH } from '@/app/api/affiliates/[id]/route';
import { ctx, makeAffiliate, makeUser, req, resetDb } from './helpers';

beforeEach(resetDb);

it('reads typed amounts', () => {
  expect(['1200', '$1,200', 'S$1.5k', '2m', ' ', '0', '99.999'].map(parseMoney)).toEqual([1200, 1200, 1500, 2e6, null, 0, 100]);
  for (const s of ['abc', '-5', '1200 per video', '5b', '9999m']) expect(parseMoney(s)).toBeUndefined();
});

it('saves and clears amounts, and sorts by them with blanks last both ways', async () => {
  const { cookie } = await makeUser('MEMBER');
  const [a, b] = [await makeAffiliate('fx.a'), await makeAffiliate('fx.b')];
  await makeAffiliate('fx.blank');
  const save = (id: string, body: object, c?: string) => PATCH(req(`/api/affiliates/${id}`, { method: 'PATCH', body, cookie: c }), ctx(id));
  expect((await save(a.id, { talentFee: -1 }, cookie)).status).toBe(400);
  expect((await save(a.id, { talentFee: 500, gmv: 9000 }, cookie)).status).toBe(200);
  await save(b.id, { talentFee: 200, gmv: 20000 }, cookie);
  const order = async (sort: string, dir: string) => {
    const f = parseFilters(new URLSearchParams(filtersToQuery(parseFilters({ sort, dir }))));
    return (await prisma.affiliate.findMany({ where: affiliateWhere(f), orderBy: affiliateOrder(f) })).map((x) => x.handle);
  };
  expect(await order('fee', 'asc')).toEqual(['fx.b', 'fx.a', 'fx.blank']);
  expect(await order('fee', 'desc')).toEqual(['fx.a', 'fx.b', 'fx.blank']);
  expect(await order('gmv', 'desc')).toEqual(['fx.b', 'fx.a', 'fx.blank']);
  await save(a.id, { gmv: null }, cookie);
  expect(await prisma.affiliate.findUnique({ where: { id: a.id } })).toMatchObject({ talentFee: 500, gmv: null });
});

it('never shows a fee or GMV to a client', async () => {
  const client = await prisma.client.create({ data: { name: 'C', campaigns: { create: { name: 'K' } }, shares: { create: { token: 'fixture-token' } } }, include: { campaigns: true } });
  const a = await makeAffiliate('fx.sent', { talentFee: 777123, gmv: 888123 });
  await prisma.engagement.create({ data: { campaignId: client.campaigns[0].id, affiliateId: a.id, clientSharedAt: new Date() } });
  const p = await portalForShare('fixture-token');
  expect(p!.talent).toHaveLength(1);
  expect(JSON.stringify(p)).not.toMatch(/777123|888123|talentFee|gmv/i);
});
