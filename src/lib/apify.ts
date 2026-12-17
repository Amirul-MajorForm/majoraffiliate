// Apify actor clockworks/tiktok-scraper, server side only.
// Input/output checked against the actor's published schema (build 0.0.676, Dec 2026):
//   input: profiles[], resultsPerPage, profileSorting, profileScrapeSections, excludePinnedPosts, postURLs[]
//   output items: id, text, createTimeISO, webVideoUrl, isPinned, isAd, diggCount, commentCount, shareCount,
//                 playCount, collectCount, videoMeta{duration, coverUrl}, authorMeta{id, name, nickName, avatar, fans, ...},
//                 mediaUrls[] (with shouldDownloadVideos: Apify key-value store links that do not expire with the run)
import { prisma } from './db';
import { config } from './config';

const ACTOR = 'clockworks~tiktok-scraper';

export type ApifyItem = {
  id?: string;
  text?: string;
  createTimeISO?: string;
  webVideoUrl?: string;
  isPinned?: boolean;
  isAd?: boolean;
  isSponsored?: boolean;
  diggCount?: number;
  commentCount?: number;
  shareCount?: number;
  playCount?: number;
  collectCount?: number;
  videoMeta?: { duration?: number; coverUrl?: string; originalCoverUrl?: string };
  hasTikTokShopProduct?: boolean; // Shop videos: the actor cannot download these
  mediaUrls?: string[]; // only when shouldDownloadVideos is on: links to the saved files in Apify storage
  authorMeta?: {
    id?: string;
    name?: string;
    nickName?: string;
    avatar?: string;
    originalAvatarUrl?: string;
    signature?: string;
    fans?: number;
    following?: number;
    heart?: number;
    video?: number;
    privateAccount?: boolean;
  };
  error?: string;
  errorCode?: string;
  input?: string;
  url?: string;
};

export class LimitError extends Error {}

/** Throws LimitError when a run would exceed the hourly or monthly cap. */
export async function checkLimits() {
  if (!config.apifyToken) throw new LimitError('TikTok lookups are off: no Apify token is set.');
  const hourAgo = new Date(Date.now() - 3600e3);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [hour, month] = await Promise.all([
    prisma.refreshJob.count({ where: { usedActor: true, startedAt: { gte: hourAgo } } }),
    prisma.refreshJob.count({ where: { usedActor: true, startedAt: { gte: monthStart } } }),
  ]);
  if (hour >= config.maxRunsPerHour) throw new LimitError('Hourly lookup limit reached. Try again later.');
  if (month >= config.monthlyRunCap) throw new LimitError('Monthly lookup limit reached. An admin can raise APIFY_MONTHLY_RUN_CAP.');
}

export async function runActor(input: Record<string, unknown>, timeoutSecs = 120): Promise<ApifyItem[]> {
  const url = `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=${timeoutSecs}&clean=true`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apifyToken}` },
    body: JSON.stringify({
      shouldDownloadVideos: false,
      shouldDownloadCovers: false,
      shouldDownloadAvatars: false,
      shouldDownloadSlideshowImages: false,
      shouldDownloadMusicCovers: false,
      commentsPerPost: 0,
      ...input,
    }),
    signal: AbortSignal.timeout((timeoutSecs + 20) * 1000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Apify returned ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as ApifyItem[]) : [];
}

export function profileInput(handleOrId: string) {
  return {
    profiles: [handleOrId],
    resultsPerPage: config.resultsPerProfile,
    profileSorting: 'latest',
    profileScrapeSections: ['videos'],
    excludePinnedPosts: false,
  };
}

export function postsInput(urls: string[]) {
  return { postURLs: urls, resultsPerPage: 1 };
}
