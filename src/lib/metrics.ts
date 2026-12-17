export const ENGAGEMENT_SAMPLE = 12;

export type PostStats = {
  postedAt?: Date | string | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  views?: number | bigint | null;
  isPinned?: boolean | null;
};

export type EngagementResult = { rate: number | null; sample: number; avgViews: number | null };

/**
 * Avg. engagement / followers (last N videos):
 * mean of (likes + comments + shares) over the latest N unpinned videos, divided by followers, times 100.
 * Returns rate null when followers are missing or zero, or when there are no usable videos.
 */
export function engagementRate(followers: number | null | undefined, posts: PostStats[], n = ENGAGEMENT_SAMPLE): EngagementResult {
  const usable = posts
    .filter((p) => !p.isPinned && p.likes != null && p.comments != null && p.shares != null)
    .sort((a, b) => time(b.postedAt) - time(a.postedAt))
    .slice(0, n);
  const views = usable.map((p) => (p.views == null ? null : Number(p.views))).filter((v): v is number => v != null);
  const avgViews = views.length ? views.reduce((a, b) => a + b, 0) / views.length : null;
  if (!followers || followers <= 0 || usable.length === 0) return { rate: null, sample: usable.length, avgViews };
  const mean = usable.reduce((a, p) => a + (p.likes! + p.comments! + p.shares!), 0) / usable.length;
  return { rate: (mean / followers) * 100, sample: usable.length, avgViews };
}

function time(d: Date | string | null | undefined): number {
  if (!d) return 0;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** Per-video engagement, for display on a single post. */
export function postEngagement(followers: number | null | undefined, p: PostStats): number | null {
  if (!followers || followers <= 0 || p.likes == null || p.comments == null || p.shares == null) return null;
  return ((p.likes + p.comments + p.shares) / followers) * 100;
}
