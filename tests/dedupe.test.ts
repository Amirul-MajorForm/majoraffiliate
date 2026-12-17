import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createAffiliate, applyProfile, findByHandle, profileFromItems, type ProfileData } from '@/lib/affiliates';
import { resetDb } from './helpers';

beforeEach(resetDb);

const profile = (handle: string, tiktokId = '6800000000000000001', followers = 5000): ProfileData => ({
  tiktokId, handle, displayName: 'Fixture Person', avatarUrl: null, bio: null, followers, following: 10, likesTotal: 1000, videoCount: 3, privateAccount: false,
  posts: [1, 2, 3].map((i) => ({ videoId: `74000000000000000${i}0`, url: `https://www.tiktok.com/@${handle}/video/74000000000000000${i}0`, caption: null, postedAt: new Date(Date.UTC(2026, 10, i)), coverUrl: null, durationSec: 10, views: 1000, likes: 100, comments: 5, shares: 5, saves: 1, isPinned: false, isAd: false })),
});

describe('profile dedupe', () => {
  it('adding the same handle twice, in any form, keeps one person', async () => {
    const a = await createAffiliate({ handle: 'Fixture.Person' });
    const b = await createAffiliate({ handle: '@fixture.person' });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.affiliate.id).toBe(a.affiliate.id);
    expect(await prisma.affiliate.count()).toBe(1);
  });

  it('a handle change on TikTok updates the same person and keeps the old handle findable', async () => {
    const first = await createAffiliate({ handle: 'old.name', data: profile('old.name') });
    const again = await createAffiliate({ handle: 'new.name', data: profile('new.name') });
    expect(again.created).toBe(false);
    expect(again.handleChangedFrom).toBe('old.name');
    expect(again.affiliate.id).toBe(first.affiliate.id);
    expect(await prisma.affiliate.count()).toBe(1);
    expect((await findByHandle('old.name'))?.id).toBe(first.affiliate.id);
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: first.affiliate.id } })).handle).toBe('new.name');
  });

  it('two records that turn out to be one TikTok account are merged, work and history included', async () => {
    const a = await createAffiliate({ handle: 'person.a' });
    const b = await createAffiliate({ handle: 'person.b' });
    const client = await prisma.client.create({ data: { name: 'C' } });
    const k = await prisma.campaign.create({ data: { clientId: client.id, name: 'K' } });
    await prisma.engagement.create({ data: { campaignId: k.id, affiliateId: b.affiliate.id, status: 'CONTACTED' } });
    await applyProfile(a.affiliate.id, profile('person.a', '6800000000000000009'));
    await applyProfile(b.affiliate.id, profile('person.b', '6800000000000000009'));
    expect(await prisma.affiliate.count()).toBe(1);
    const kept = await prisma.affiliate.findFirstOrThrow({ include: { engagements: true, handles: true } });
    expect(kept.engagements).toHaveLength(1);
    expect(kept.handles.map((h) => h.handle).sort()).toEqual(['person.a', 'person.b']);
  });

  it('keeps hand-edited names when TikTok data refreshes', async () => {
    const a = await createAffiliate({ handle: 'edited', data: profile('edited') });
    await prisma.affiliate.update({ where: { id: a.affiliate.id }, data: { displayName: 'Our Name For Them', manualFields: ['displayName'] } });
    await applyProfile(a.affiliate.id, profile('edited', '6800000000000000001', 9000));
    const row = await prisma.affiliate.findUniqueOrThrow({ where: { id: a.affiliate.id } });
    expect(row.displayName).toBe('Our Name For Them');
    expect(row.followers).toBe(9000);
    expect(row.engagementRate).toBeCloseTo(((100 + 5 + 5) / 9000) * 100, 5);
  });

  it('reads the Apify actor output into a profile', () => {
    const items = [
      { id: '7400000000000000001', text: 'hi', createTimeISO: '2026-11-01T00:00:00.000Z', webVideoUrl: 'https://www.tiktok.com/@x.y/video/7400000000000000001', isPinned: true, diggCount: 10, commentCount: 1, shareCount: 1, playCount: 100, videoMeta: { coverUrl: 'https://p16.example/c.jpg', duration: 9 }, authorMeta: { id: '6800000000000000077', name: 'X.Y', nickName: 'X Y', avatar: 'https://p16.example/a.jpg', fans: 1234, following: 5, heart: 99, video: 7, privateAccount: false } },
    ];
    const p = profileFromItems('x.y', items as never)!;
    expect(p).toMatchObject({ tiktokId: '6800000000000000077', handle: 'x.y', followers: 1234, displayName: 'X Y' });
    expect(p.posts[0]).toMatchObject({ videoId: '7400000000000000001', isPinned: true, likes: 10 });
  });
});
