// The client-facing view: what a client sees when they open their read-only link (/c/<token>).
// Only campaign names, creators' TikTok handles, videos and their public stats. Never names,
// WhatsApp numbers, addresses, team notes or anything else from the team side. Creators the team
// has sent to the client also show their progress and the client's own answer.
import { randomBytes } from 'node:crypto';
import type { VideoItem } from '@/components/VideoGrid';
import { prisma } from './db';
import { coverSrc } from './covers';
import { avatarSrc } from './avatar-src';
import { profileUrl } from './tiktok';
import type { PortalTalent } from './client-review';

export const DEMO_TOKEN = 'demo';

export type PortalCreator = { handle: string; videos: number; views: number; er: number | null };
export type PortalStats = { videos: number; creators: number; views: number; likes: number; comments: number; shares: number; er: number | null; erVideos: number };
export type Portal = {
  token: string;
  demo: boolean;
  clientName: string;
  /** Real client names on the page, so "Hide brand names" can mask them in titles and captions. */
  brandNames: string[];
  campaigns: { id: string; name: string; videos: number }[];
  picked: { id: string; name: string } | null;
  total: number;
  videos: VideoItem[];
  stats: PortalStats;
  creators: PortalCreator[];
  /** Creators the team sent for approval and tracking. */
  talent: PortalTalent[];
  updatedAt: string | null;
};

export const newShareToken = () => randomBytes(24).toString('base64url');

/** A live, unrevoked link, or null. */
export async function shareFromToken(token: string | null | undefined) {
  if (!token || token.length > 100 || token === DEMO_TOKEN) return null;
  const s = await prisma.clientShare.findUnique({ where: { token } });
  return s && !s.revokedAt ? s : null;
}

/** The clients whose videos a link shows: one for a client link, several for a demo link. */
export const shareClientIds = (s: { clientId: string | null; clientIds: string[] }) => (s.clientId ? [s.clientId] : s.clientIds);
export const DEMO_TITLE = 'Sample brand';

/** Can someone holding this link see this video (its file and cover)? */
export async function shareCanSee(token: string | null | undefined, videoId: string): Promise<boolean> {
  const s = await shareFromToken(token);
  if (!s) return false;
  const v = await prisma.trackedVideo.findUnique({ where: { id: videoId }, select: { state: true, campaign: { select: { clientId: true } } } });
  return !!v && v.state === 'OK' && !!v.campaign && shareClientIds(s).includes(v.campaign.clientId);
}

/** Can someone holding this link see this creator's photo? Only creators sent to that client. */
export async function shareCanSeeCreator(token: string | null | undefined, affiliateId: string): Promise<boolean> {
  const s = await shareFromToken(token);
  if (!s?.clientId) return false;
  return !!(await prisma.engagement.findFirst({ where: { affiliateId, ...sentTo(s.clientId) }, select: { id: true } }));
}

/** Creators a client can see on their link. Blacklisted creators drop off it. */
export const sentTo = (clientId: string) => ({ clientSharedAt: { not: null }, campaign: { clientId }, affiliate: { isBlacklisted: false } });

type StatRow = { handle: string | null; views: number | null; likes: number | null; comments: number | null; shares: number | null };

/** Totals, engagement rate by views (over videos with full counts) and the creator table. */
export function summarise(rows: StatRow[]): { stats: PortalStats; creators: PortalCreator[] } {
  const sum = (k: 'views' | 'likes' | 'comments' | 'shares') => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
  const full = (r: StatRow) => r.views != null && r.views > 0 && r.likes != null && r.comments != null && r.shares != null;
  const rate = (list: StatRow[]) => {
    const counted = list.filter(full);
    const views = counted.reduce((s, r) => s + r.views!, 0);
    return { er: views ? (counted.reduce((s, r) => s + r.likes! + r.comments! + r.shares!, 0) / views) * 100 : null, n: counted.length };
  };
  const byHandle = new Map<string, StatRow[]>();
  for (const r of rows) if (r.handle) byHandle.set(r.handle, [...(byHandle.get(r.handle) ?? []), r]);
  const creators = [...byHandle].map(([handle, list]) => ({ handle, videos: list.length, views: list.reduce((s, r) => s + (r.views ?? 0), 0), er: rate(list).er }))
    .sort((a, b) => b.views - a.views);
  const all = rate(rows);
  return {
    stats: { videos: rows.length, creators: byHandle.size, views: sum('views'), likes: sum('likes'), comments: sum('comments'), shares: sum('shares'), er: all.er, erVideos: all.n },
    creators,
  };
}

/**
 * The view behind a live link. A client link shows that client; a demo link shows the real videos
 * of several clients under one made-up name. Only videos that are live on TikTok are shown.
 */
export async function portalForShare(token: string, campaignId?: string): Promise<Portal | null> {
  const share = await shareFromToken(token);
  if (!share) return null;
  const clients = await prisma.client.findMany({
    where: { id: { in: shareClientIds(share) } },
    orderBy: { name: 'asc' },
    include: { campaigns: { orderBy: [{ startDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], select: { id: true, name: true } } },
  });
  if (!clients.length) return null;
  const client = { name: share.clientId ? clients[0].name : share.title || DEMO_TITLE, campaigns: clients.flatMap((c) => c.campaigns) };
  const all = await prisma.trackedVideo.findMany({
    where: { campaignId: { in: client.campaigns.map((k) => k.id) }, state: 'OK' },
    orderBy: [{ postedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    include: { affiliate: { select: { handle: true } }, campaign: { select: { name: true } } },
  });
  const count = new Map<string, number>();
  for (const v of all) count.set(v.campaignId!, (count.get(v.campaignId!) ?? 0) + 1);
  // Demo links show several real clients under a made-up name, so nobody's approvals appear there.
  const sent = share.clientId
    ? await prisma.engagement.findMany({
        where: sentTo(share.clientId),
        orderBy: [{ clientSharedAt: 'desc' }, { id: 'asc' }],
        include: { affiliate: { select: { id: true, handle: true, avatarUrl: true, followers: true, engagementRate: true, canLivestream: true, canVideo: true } }, campaign: { select: { name: true } }, _count: { select: { videos: { where: { state: 'OK' } } } } },
      })
    : [];
  const withTalent = new Set(sent.map((e) => e.campaignId));
  // Campaigns with nothing to show yet stay out of the client's view.
  const campaigns = client.campaigns.filter((k) => count.has(k.id) || withTalent.has(k.id)).map((k) => ({ id: k.id, name: k.name, videos: count.get(k.id) ?? 0 }));
  const picked = campaigns.find((k) => k.id === campaignId) ?? null;
  const shown = picked ? all.filter((v) => v.campaignId === picked.id) : all;
  const q = `?s=${encodeURIComponent(token)}`;
  const videos: VideoItem[] = shown.map((v) => {
    const handle = v.affiliate?.handle ?? v.authorHandle;
    const cover = coverSrc(v);
    return {
      id: v.id, videoId: v.videoId, url: v.url, canonicalUrl: v.canonicalUrl, caption: v.caption, postedAt: v.postedAt?.toISOString() ?? null,
      coverUrl: cover?.startsWith('/api/') ? cover + q : cover,
      views: v.views?.toString() ?? null, likes: v.likes, comments: v.comments, shares: v.shares, state: v.state,
      context: [handle ? `@${handle}` : null, picked ? null : v.campaign?.name].filter(Boolean).join(' · ') || null,
      authorHandle: handle, file: v.fileKey ? 'saved' : null,
    };
  });
  const talent: PortalTalent[] = sent.filter((e) => !picked || e.campaignId === picked.id).map((e) => {
    const src = avatarSrc(e.affiliate);
    return {
      id: e.id, handle: e.affiliate.handle, profileUrl: profileUrl(e.affiliate.handle), avatar: src && `${src}&s=${encodeURIComponent(token)}`,
      followers: e.affiliate.followers == null ? null : Number(e.affiliate.followers), engagementRate: e.affiliate.engagementRate == null ? null : Number(e.affiliate.engagementRate),
      canLivestream: e.affiliate.canLivestream, canVideo: e.affiliate.canVideo, campaign: e.campaign.name,
      status: e.status, decision: e.clientDecision, note: e.clientNote, videos: e._count.videos,
    };
  });
  const { stats, creators } = summarise(shown.map((v) => ({ handle: v.affiliate?.handle ?? v.authorHandle, views: v.views == null ? null : Number(v.views), likes: v.likes, comments: v.comments, shares: v.shares })));
  const updated = shown.reduce<Date | null>((m, v) => (v.metricsAt && (!m || v.metricsAt > m) ? v.metricsAt : m), null);
  await prisma.clientShare.update({ where: { id: share.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } });
  return { token, demo: false, clientName: client.name, brandNames: clients.map((c) => c.name), campaigns, picked: picked && { id: picked.id, name: picked.name }, total: all.length, videos, stats, creators, talent, updatedAt: updated?.toISOString() ?? null };
}

// ---- Demo ----
// A made-up brand for pitches. Nothing here comes from the database or any real workbook, and
// nothing links to TikTok: handles, captions, covers and numbers are all invented.

const DEMO_CAMPAIGNS = [
  { id: 'launch', name: 'Vitamin C Serum Launch', start: '2026-10-06', count: 14 },
  { id: 'sale', name: '11.11 Mega Sale', start: '2026-11-01', count: 12 },
  { id: 'always-on', name: 'Always-on Reviews', start: '2026-08-04', count: 10 },
];
const DEMO_HANDLES = ['glowwith.mei', 'skintalk.sg', 'nadia.everyday', 'thebudgetbeauty', 'jules.unboxes', 'morningroutine.kai', 'aisyah.reviews', 'littlelab.finds', 'dewy.daniel', 'shopwith.priya', 'routine.by.rin', 'ohsoclara'];
const DEMO_CAPTIONS = [
  'Two weeks with this serum, here is my honest take',
  'Unboxing my 11.11 haul, this one surprised me',
  'Morning routine but make it 3 steps',
  'Dull skin fix that actually worked for me',
  'Is it worth the hype? Before and after',
  'POV: you finally found a serum that does not sting',
  'Get ready with me, glass skin edition',
  'My top pick from the sale, linked below',
  'Testing this on my sensitive skin for 7 days',
  'Things I would buy again, skincare edition',
  'Quick review in under a minute',
  'Day 1 vs day 14, no filter',
];
const PALETTES = [
  ['#f9a8d4', '#7c3aed'], ['#fdba74', '#db2777'], ['#a5f3fc', '#6366f1'], ['#fde68a', '#f97316'],
  ['#c4b5fd', '#0ea5e9'], ['#bbf7d0', '#0d9488'], ['#fecdd3', '#9333ea'], ['#fef3c7', '#e11d48'],
];

/** Small deterministic generator so the demo shows the same numbers on every visit. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function demoCover(i: number, caption: string): string {
  const [a, b] = PALETTES[i % PALETTES.length];
  const words = caption.split(' ').slice(0, 4).join(' ');
  const safe = words.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="270" height="480" fill="url(#g)"/><circle cx="${60 + (i * 37) % 150}" cy="${120 + (i * 53) % 160}" r="70" fill="#fff" fill-opacity=".18"/><rect x="104" y="250" width="62" height="120" rx="14" fill="#fff" fill-opacity=".85"/><rect x="118" y="232" width="34" height="24" rx="6" fill="#fff" fill-opacity=".7"/><text x="135" y="420" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" font-weight="700" fill="#fff">${safe}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type DemoVideo = VideoItem & { campaignId: string };

function demoVideos(): DemoVideo[] {
  const r = rng(20261221);
  const out: DemoVideo[] = [];
  let n = 0;
  for (const k of DEMO_CAMPAIGNS) {
    for (let i = 0; i < k.count; i++, n++) {
      const handle = DEMO_HANDLES[Math.floor(r() * DEMO_HANDLES.length)];
      const caption = DEMO_CAPTIONS[n % DEMO_CAPTIONS.length];
      const views = Math.round(2500 + r() ** 2.2 * 420_000);
      const likes = Math.round(views * (0.03 + r() * 0.07));
      const comments = Math.round(likes * (0.02 + r() * 0.05));
      const shares = Math.round(likes * (0.03 + r() * 0.1));
      const posted = new Date(new Date(k.start).getTime() + Math.floor(r() * 40) * 864e5);
      out.push({
        id: `demo-${n}`, videoId: null, url: '', canonicalUrl: null, coverUrl: demoCover(n, caption), caption,
        postedAt: posted.toISOString(), views: String(views), likes, comments, shares, state: 'OK',
        context: `@${handle}`, authorHandle: handle, demo: true, campaignId: k.id,
      });
    }
  }
  return out.sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''));
}

export function demoPortal(campaignId?: string): Portal {
  const all = demoVideos();
  const picked = DEMO_CAMPAIGNS.find((k) => k.id === campaignId) ?? null;
  const shown = picked ? all.filter((v) => v.campaignId === picked.id) : all;
  const name = new Map(DEMO_CAMPAIGNS.map((k) => [k.id, k.name]));
  const videos = shown.map((v) => ({ ...v, context: picked ? v.context : `${v.context} · ${name.get(v.campaignId)}` }));
  const { stats, creators } = summarise(shown.map((v) => ({ handle: v.authorHandle ?? null, views: Number(v.views), likes: v.likes, comments: v.comments, shares: v.shares })));
  return {
    token: DEMO_TOKEN, demo: true, clientName: 'Luma Skin (sample brand)', brandNames: ['Luma Skin'],
    campaigns: DEMO_CAMPAIGNS.map((k) => ({ id: k.id, name: k.name, videos: k.count })),
    picked: picked && { id: picked.id, name: picked.name }, total: all.length, videos, stats, creators, talent: [],
    updatedAt: new Date(Date.now() - 2 * 3600e3).toISOString(),
  };
}
