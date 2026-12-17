import { describe, expect, it } from 'vitest';
import { engagementRate } from '@/lib/metrics';

const post = (days: number, likes: number, comments = 0, shares = 0, extra = {}) => ({ postedAt: new Date(Date.UTC(2026, 11, 1) - days * 864e5), likes, comments, shares, views: likes * 10, ...extra });

describe('engagement rate', () => {
  it('is the mean of (likes + comments + shares) / followers over the latest 12 unpinned videos, as a percent', () => {
    const posts = Array.from({ length: 15 }, (_, i) => post(i, 100, 10, 10));
    posts.push(post(-1, 999999, 0, 0, { isPinned: true })); // pinned: left out even though newest
    posts.push(post(20, 999999)); // older than the 12 latest: left out
    const r = engagementRate(1000, posts);
    expect(r.sample).toBe(12);
    expect(r.rate).toBeCloseTo(12, 5); // (100+10+10)/1000*100
  });
  it('returns no rate when followers or posts are missing', () => {
    expect(engagementRate(null, [post(1, 10)]).rate).toBeNull();
    expect(engagementRate(0, [post(1, 10)]).rate).toBeNull();
    expect(engagementRate(1000, []).rate).toBeNull();
  });
  it('uses fewer than 12 when that is all there is', () => {
    const r = engagementRate(200, [post(1, 10), post(2, 30)]);
    expect(r.sample).toBe(2);
    expect(r.rate).toBeCloseTo(10, 5);
  });
});
