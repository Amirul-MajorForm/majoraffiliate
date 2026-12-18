// Apify actor clockworks/tiktok-scraper, server side only.
// Input/output checked against the actor's published schema (build 0.0.676, Dec 2026):
//   input: profiles[], resultsPerPage, profileSorting, profileScrapeSections, excludePinnedPosts, postURLs[]
//   output items: id, text, createTimeISO, webVideoUrl, isPinned, isAd, diggCount, commentCount, shareCount,
//                 playCount, collectCount, videoMeta{duration, coverUrl}, authorMeta{id, name, nickName, avatar, fans, ...},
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
/**
 * Throw a LimitError when a cap is reached. Saving client videos ('download') does not count toward
 * or wait for the hourly cap, so profile lookups never pause behind it; the monthly cap covers both.
 */
/**
 * 'download' (saving client videos) and 'stats' (a person asked to refresh a client's or campaign's
 * video stats) skip the hourly cap and don't count toward it. The monthly cap covers everything.
 */
/** Scraper runs counted against the caps: lookups in the last hour, and all runs this month (UTC). */
export async function usage() {
  const hourAgo = new Date(Date.now() - 3600e3);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [hour, month] = await Promise.all([
    prisma.refreshJob.count({ where: { usedActor: true, startedAt: { gte: hourAgo }, NOT: { trigger: { in: ['download', 'stats'] } } } }),
    prisma.refreshJob.count({ where: { usedActor: true, startedAt: { gte: monthStart } } }),
  ]);
  return { hour, month, hourCap: config.maxRunsPerHour, monthCap: config.monthlyRunCap };
}

export async function checkLimits(kind: 'lookup' | 'download' | 'stats' = 'lookup') {
  if (!config.apifyToken) throw new LimitError('TikTok lookups are off: no Apify token is set.');
  const { hour, month } = await usage();
  if (kind === 'lookup' && hour >= config.maxRunsPerHour) throw new LimitError('Hourly lookup limit reached. Try again later.');
  if (month >= config.monthlyRunCap) throw new LimitError('Monthly lookup limit reached. An admin can raise APIFY_MONTHLY_RUN_CAP.');
}

const DONE = new Set(['SUCCEEDED', 'FAILED', 'TIMED-OUT', 'ABORTED']);

async function apifyJson(url: string, init: RequestInit = {}, waitSecs = 0): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apifyToken}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout((waitSecs + 30) * 1000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Apify returned ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
  return res.json();
}

/**
 * Start a scraper run, wait for it, and return its results. A run that times out still returns
 * what it collected: one post TikTok won't serve can keep the actor retrying until the timeout,
 * and the other posts in the batch (already paid for) shouldn't be thrown away because of it.
 */
export async function runActor(input: Record<string, unknown>, timeoutSecs = 120): Promise<ApifyItem[]> {
  type Run = { data?: { id?: string; status?: string; defaultDatasetId?: string } };
  let run = (await apifyJson(`https://api.apify.com/v2/acts/${ACTOR}/runs?timeout=${timeoutSecs}&waitForFinish=60`, {
    method: 'POST',
    body: JSON.stringify({
      shouldDownloadVideos: false,
      shouldDownloadCovers: false,
      shouldDownloadAvatars: false,
      shouldDownloadSlideshowImages: false,
      shouldDownloadMusicCovers: false,
      commentsPerPost: 0,
      ...input,
    }),
  }, 60)) as Run;
  const id = run.data?.id;
  if (!id) throw new Error('Apify did not start the run.');
  const deadline = Date.now() + (timeoutSecs + 90) * 1000;
  while (!DONE.has(run.data?.status ?? '') && Date.now() < deadline) {
    run = (await apifyJson(`https://api.apify.com/v2/actor-runs/${id}?waitForFinish=60`, {}, 60)) as Run;
  }
  const status = run.data?.status ?? 'UNKNOWN';
  const dataset = run.data?.defaultDatasetId;
  const items = dataset ? await apifyJson(`https://api.apify.com/v2/datasets/${dataset}/items?clean=true`) : [];
  const list = Array.isArray(items) ? (items as ApifyItem[]) : [];
  if (status !== 'SUCCEEDED') {
    console.log(`[apify] run ${id} ended ${status} with ${list.length} result${list.length === 1 ? '' : 's'}`);
    if (!list.length) throw new Error(`Apify run ${id} ended ${status} with no results.`);
  }
  return list;
}

// Video files come from a separate actor, epctex/tiktok-video-downloader: unlike the scraper above
// it can fetch videos with TikTok Shop links. Checked against its published schema (Dec 2026):
//   input: startUrls[] (post URLs), storageType 'apify'
//   output items: sourceUrl, downloadUrl (Apify key-value store link), status 'succeeded' | ..., error, inputSource{url}
const DOWNLOADER = 'epctex~tiktok-video-downloader';

export type DownloadItem = {
  sourceUrl?: string;
  downloadUrl?: string | null;
  status?: string;
  error?: string | null;
  inputSource?: { url?: string };
};

export async function runDownloader(urls: string[], timeoutSecs = 300): Promise<DownloadItem[]> {
  const url = `https://api.apify.com/v2/acts/${DOWNLOADER}/run-sync-get-dataset-items?timeout=${timeoutSecs}&memory=1024&clean=true`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apifyToken}` },
    body: JSON.stringify({ startUrls: urls, storageType: 'apify' }),
    signal: AbortSignal.timeout((timeoutSecs + 20) * 1000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Apify downloader returned ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as DownloadItem[]) : [];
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
