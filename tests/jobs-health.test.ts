import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { failStaleJobs, processQueue } from '@/lib/jobs';
import { jobStatus } from '@/lib/job-status';
import { needsFile } from '@/lib/video-files';
import { POST as actions } from '@/app/api/jobs/actions/route';
import { resetDb, makeUser, makeAffiliate, req } from './helpers';

beforeEach(async () => {
  await resetDb();
});

async function clientVideo(n: number, extra: Record<string, unknown> = {}) {
  const client = await prisma.client.upsert({ where: { name: 'Fixture Jobs Co' }, update: {}, create: { name: 'Fixture Jobs Co' } });
  const campaign = await prisma.campaign.upsert({ where: { clientId_name: { clientId: client.id, name: 'Fixture Run' } }, update: {}, create: { clientId: client.id, name: 'Fixture Run' } });
  const a = await makeAffiliate(`fx.jobs${n}`);
  const id = `74000000000000005${n}`;
  return prisma.trackedVideo.create({
    data: { dedupeKey: `v:${id}`, videoId: id, url: `https://www.tiktok.com/@fx.jobs${n}/video/${id}`, sourceUrls: [], canonicalUrl: `https://www.tiktok.com/@fx.jobs${n}/video/${id}`, affiliateId: a.id, campaignId: campaign.id, state: 'OK', ...extra },
  });
}

describe('background jobs health', () => {
  it('marks jobs left running for over 30 minutes as failed', async () => {
    const old = await prisma.refreshJob.create({ data: { kind: 'VIDEO', status: 'RUNNING', trigger: 'download', startedAt: new Date(Date.now() - 45 * 60e3) } });
    const fresh = await prisma.refreshJob.create({ data: { kind: 'VIDEO', status: 'RUNNING', trigger: 'download', startedAt: new Date() } });
    expect(await failStaleJobs()).toBe(1);
    expect((await prisma.refreshJob.findUniqueOrThrow({ where: { id: old.id } })).status).toBe('FAILED');
    expect((await prisma.refreshJob.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe('RUNNING');
  });

  it('runs requested jobs first and records why a stats refresh was skipped', async () => {
    const v = await clientVideo(1);
    const bg = await prisma.refreshJob.create({ data: { kind: 'VIDEO', trigger: 'schedule', videoIds: [v.id], createdAt: new Date(Date.now() - 60e3) } });
    const asked = await prisma.refreshJob.create({ data: { kind: 'VIDEO', trigger: 'stats', videoIds: [v.id] } });
    expect(await processQueue(5, { priority: true })).toBe(1);
    const done = await prisma.refreshJob.findUniqueOrThrow({ where: { id: asked.id } });
    expect(done.status).toBe('SKIPPED');
    expect(done.error).toMatch(/no Apify token/);
    expect((await prisma.refreshJob.findUniqueOrThrow({ where: { id: bg.id } })).status).toBe('QUEUED');
  });

  it('retries missing downloads and re-downloads saved ones without losing the copy', async () => {
    const { cookie } = await makeUser('ADMIN');
    const missing = await clientVideo(2, { fileAttempts: 3, fileError: 'Fixture error' });
    const saved = await clientVideo(3, { fileKey: 'videos/x.mp4', fileAttempts: 1 });
    let res = await actions(req('/api/jobs/actions', { method: 'POST', body: { action: 'retry-downloads' }, cookie }), undefined as never);
    expect((await res.json()).count).toBe(1);
    const ids = async () => (await prisma.trackedVideo.findMany({ where: needsFile, select: { id: true } })).map((x) => x.id);
    expect(await ids()).toEqual([missing.id]);
    res = await actions(req('/api/jobs/actions', { method: 'POST', body: { action: 'redownload-all' }, cookie }), undefined as never);
    expect((await res.json()).count).toBe(2);
    expect((await ids()).sort()).toEqual([missing.id, saved.id].sort());
    expect((await prisma.trackedVideo.findUniqueOrThrow({ where: { id: saved.id } })).fileKey).toBe('videos/x.mp4');
    const s = await jobStatus();
    expect(s.videos.total).toBe(2);
    expect(s.videos.waiting).toBe(2);
  });
});
