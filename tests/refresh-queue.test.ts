import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { markLookupFailed, queueAllNeedingRefresh } from '@/lib/affiliates';
import { scheduleDue } from '@/lib/jobs';
import { POST as refreshNeeded } from '@/app/api/affiliates/refresh-needed/route';
import { resetDb, makeUser, req, makeAffiliate } from './helpers';

const later = () => new Date(Date.now() + 3 * 864e5);

beforeEach(async () => {
  await resetDb();
  process.env.APIFY_TOKEN = 'test-token';
});
afterEach(() => {
  process.env.APIFY_TOKEN = '';
  delete process.env.APIFY_MAX_RUNS_PER_HOUR;
});

describe('profiles waiting for a lookup', () => {
  it('a lookup cap does not push the profile back', async () => {
    const due = new Date(Date.now() - 60e3);
    const a = await makeAffiliate('fx.capped', { enrichmentStatus: 'NEEDS_REFRESH', nextRefreshAt: due });
    await markLookupFailed(a.id, { ok: false, reason: 'limit', error: 'Hourly lookup limit reached.' });
    const after = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(after.nextRefreshAt).toEqual(due);
    expect(after.lastRefreshError).toBeNull();
  });

  it('a passing failure retries within hours, an unknown account waits two days', async () => {
    const a = await makeAffiliate('fx.flaky');
    await markLookupFailed(a.id, { ok: false, reason: 'failed', error: 'Apify returned 502' });
    const flaky = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.id } });
    expect(flaky.nextRefreshAt!.getTime() - Date.now()).toBeLessThanOrEqual(6 * 3600e3 + 5e3);
    const b = await makeAffiliate('fx.gone');
    await markLookupFailed(b.id, { ok: false, reason: 'not_found', error: 'No TikTok account found.' });
    const gone = await prisma.affiliate.findUniqueOrThrow({ where: { id: b.id } });
    expect(gone.enrichmentStatus).toBe('NOT_FOUND');
    expect(gone.nextRefreshAt!.getTime() - Date.now()).toBeGreaterThan(864e5);
  });

  it('queues nothing while the hourly cap is reached', async () => {
    await makeAffiliate('fx.waiting', { enrichmentStatus: 'PENDING', nextRefreshAt: new Date(Date.now() - 60e3) });
    process.env.APIFY_MAX_RUNS_PER_HOUR = '0';
    expect(await scheduleDue()).toBe(0);
    expect(await prisma.refreshJob.count()).toBe(0);
    delete process.env.APIFY_MAX_RUNS_PER_HOUR;
    expect(await scheduleDue()).toBe(1);
  });

  it('"Refresh all that need it" moves only profiles missing data to the front', async () => {
    const pending = await makeAffiliate('fx.pending', { enrichmentStatus: 'PENDING', nextRefreshAt: later() });
    const stale = await makeAffiliate('fx.stale', { enrichmentStatus: 'NEEDS_REFRESH', nextRefreshAt: later() });
    const failed = await makeAffiliate('fx.failed', { enrichmentStatus: 'FAILED', nextRefreshAt: later() });
    const ok = await makeAffiliate('fx.fine', { enrichmentStatus: 'OK', nextRefreshAt: later() });
    const gone = await makeAffiliate('fx.gone2', { enrichmentStatus: 'NOT_FOUND', nextRefreshAt: later() });
    const banned = await makeAffiliate('fx.banned', { enrichmentStatus: 'NEEDS_REFRESH', isBlacklisted: true, nextRefreshAt: later() });
    const now = new Date();
    expect(await queueAllNeedingRefresh(now)).toBe(3);
    const at = async (id: string) => (await prisma.affiliate.findUniqueOrThrow({ where: { id } })).nextRefreshAt!.getTime();
    for (const a of [pending, stale, failed]) expect(await at(a.id)).toBe(now.getTime());
    for (const a of [ok, gone, banned]) expect(await at(a.id)).toBeGreaterThan(now.getTime() + 864e5);
  });

  it('the button needs a signed-in user and a token', async () => {
    await makeAffiliate('fx.pending2', { enrichmentStatus: 'PENDING', nextRefreshAt: later() });
    expect((await refreshNeeded(req('/api/affiliates/refresh-needed', { method: 'POST' }), {})).status).toBe(401);
    const { cookie } = await makeUser();
    process.env.APIFY_TOKEN = '';
    expect((await refreshNeeded(req('/api/affiliates/refresh-needed', { method: 'POST', cookie }), {})).status).toBe(503);
    process.env.APIFY_TOKEN = 'test-token';
    const res = await refreshNeeded(req('/api/affiliates/refresh-needed', { method: 'POST', cookie }), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: 1, perHour: 40 });
  });
});
