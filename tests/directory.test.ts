import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { affiliateOrder, affiliateWhere, filtersToQuery, parseFilters } from '@/lib/directory';
import { checkLinks, saveLinks } from '@/lib/videos';
import { resetDb, makeAffiliate } from './helpers';

beforeEach(resetDb);

async function world() {
  const client = await prisma.client.create({ data: { name: 'Client A' } });
  const other = await prisma.client.create({ data: { name: 'Client B' } });
  const july = await prisma.campaign.create({ data: { clientId: client.id, name: 'July' } });
  const sept = await prisma.campaign.create({ data: { clientId: client.id, name: 'Sept' } });
  const b1 = await prisma.campaign.create({ data: { clientId: other.id, name: 'B launch' } });
  const oil = await prisma.product.create({ data: { clientId: client.id, name: 'Oil' } });
  const a = await makeAffiliate('alpha', { followers: 100000, engagementRate: 4, canLivestream: true, canVideo: true });
  const b = await makeAffiliate('bravo', { followers: 20000, engagementRate: 9, canVideo: true });
  const c = await makeAffiliate('charlie', { followers: 5000, engagementRate: 1.5, canLivestream: true });
  const e1 = await prisma.engagement.create({ data: { campaignId: july.id, affiliateId: a.id, status: 'CONTENT_POSTED' } });
  await prisma.engagementProduct.create({ data: { engagementId: e1.id, productId: oil.id } });
  await prisma.engagement.create({ data: { campaignId: sept.id, affiliateId: b.id, status: 'PENDING_CONTENT' } });
  await prisma.engagement.create({ data: { campaignId: b1.id, affiliateId: c.id, status: 'CONTENT_POSTED' } });
  return { client, other, july, sept, b1, oil, a, b, c };
}
const handles = async (sp: Record<string, string>) => (await prisma.affiliate.findMany({ where: affiliateWhere(parseFilters(sp)), orderBy: affiliateOrder(parseFilters(sp)) })).map((a) => a.handle);

describe('directory filters', () => {
  it('filters by client, campaign, product and progress', async () => {
    const w = await world();
    expect(await handles({ client: w.client.id })).toEqual(['alpha', 'bravo']);
    expect(await handles({ campaign: w.july.id })).toEqual(['alpha']);
    expect(await handles({ product: w.oil.id })).toEqual(['alpha']);
    expect(await handles({ progress: 'CONTENT_POSTED' })).toEqual(['alpha', 'charlie']);
  });
  it('campaign and progress must hold on the same engagement', async () => {
    const w = await world();
    expect(await handles({ campaign: w.sept.id, progress: 'CONTENT_POSTED' })).toEqual([]);
    expect(await handles({ client: w.client.id, progress: 'PENDING_CONTENT' })).toEqual(['bravo']);
  });
  it('filters by capability, follower range and engagement range, with k/m shorthand', async () => {
    await world();
    expect(await handles({ cap: 'live' })).toEqual(['alpha', 'charlie']);
    expect(await handles({ cap: 'both' })).toEqual(['alpha']);
    expect(await handles({ fmin: '10k' })).toEqual(['alpha', 'bravo']);
    expect(await handles({ fmax: '0.05m' })).toEqual(['bravo', 'charlie']);
    expect(await handles({ emin: '3', emax: '5' })).toEqual(['alpha']);
  });
  it('searches handle, name and past handles, and sorts', async () => {
    const w = await world();
    await prisma.affiliateHandle.create({ data: { affiliateId: w.b.id, handle: 'bravo.old' } });
    expect(await handles({ q: '@BRAV' })).toEqual(['bravo']);
    expect(await handles({ q: 'bravo.old' })).toEqual(['bravo']);
    expect(await handles({ sort: 'engagement' })).toEqual(['bravo', 'alpha', 'charlie']);
    expect(await handles({ sort: 'name', dir: 'desc' })).toEqual(['charlie', 'bravo', 'alpha']);
  });
  it('keeps filters in the URL and drops defaults', () => {
    const f = parseFilters({ client: 'c1', view: 'list', sort: 'followers', fmin: '10k' });
    expect(f.fmin).toBe(10000);
    const q = filtersToQuery(f);
    expect(q).toContain('client=c1');
    expect(q).toContain('view=list');
    expect(q).not.toContain('sort=');
    expect(parseFilters(new URLSearchParams(q))).toEqual(f);
  });
});

describe('campaign videos', () => {
  it('dedupes pasted links by video ID and links them to the right creator and campaign', async () => {
    const w = await world();
    const text = 'https://www.tiktok.com/@alpha/video/7400000000000000001\nhttps://www.tiktok.com/@alpha/video/7400000000000000001?is_from_webapp=1 https://www.tiktok.com/@bravo/video/7400000000000000002\nnot a link';
    const checks = await checkLinks(text, { affiliateHandle: null, resolve: false } as never);
    expect(checks.map((c) => c.outcome)).toEqual(['add', 'duplicate_in_paste', 'add', 'invalid']);
    await prisma.$transaction((tx) => saveLinks(checks, { campaignId: w.sept.id }, tx));
    const vids = await prisma.trackedVideo.findMany({ orderBy: { videoId: 'asc' } });
    expect(vids.map((v) => [v.videoId, v.affiliateId, v.campaignId])).toEqual([
      ['7400000000000000001', w.a.id, w.sept.id],
      ['7400000000000000002', w.b.id, w.sept.id],
    ]);
    // alpha joined Sept through the video; bravo's engagement moved to Content posted.
    expect(await handles({ campaign: w.sept.id, progress: 'CONTENT_POSTED' })).toEqual(['alpha', 'bravo']);
    const again = await checkLinks('https://www.tiktok.com/@alpha/video/7400000000000000001', { affiliateHandle: null } as never);
    expect(again[0].outcome).toBe('already_tracked');
  });
  it('flags a video posted by someone else when adding to one creator', async () => {
    await world();
    const checks = await checkLinks('https://www.tiktok.com/@bravo/video/7400000000000000003', { affiliateHandle: 'alpha' } as never);
    expect(checks[0].outcome).toBe('other_author');
  });
});
