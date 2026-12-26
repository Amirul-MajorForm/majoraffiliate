import type { Prisma, EngagementStatus, Approval } from '@prisma/client';

export type Filters = {
  q: string;
  client: string;
  campaign: string;
  product: string;
  progress: EngagementStatus | '';
  approval: Approval | '';
  cap: '' | 'live' | 'video' | 'both';
  fmin: number | null;
  fmax: number | null;
  emin: number | null;
  emax: number | null;
  bl: '' | 'include' | 'only';
  data: '' | 'stale' | 'novideos';
  pref: '' | 'only';
  sort: 'followers' | 'engagement' | 'recent' | 'name' | 'fee' | 'gmv';
  dir: 'asc' | 'desc';
  view: 'gallery' | 'list';
  take: number;
};

const STATUSES = ['SHORTLISTED', 'CONTACTED', 'ARRANGE_DELIVERY', 'PENDING_CONTENT', 'CONTENT_POSTED', 'DECLINED', 'DROPPED'];
const APPROVALS = ['APPROVED', 'NOT_APPROVED', 'PENDING'];

type SP = Record<string, string | string[] | undefined> | URLSearchParams;

function pick(sp: SP, k: string): string {
  const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
  return (Array.isArray(v) ? v[0] : v ?? '').toString().trim();
}
function numOrNull(s: string): number | null {
  if (!s) return null;
  const m = s.trim().toLowerCase().match(/^([\d.]+)\s*([km]?)$/);
  if (!m) return null;
  const n = parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1);
  return Number.isFinite(n) ? n : null;
}

export function parseFilters(sp: SP): Filters {
  const sort = pick(sp, 'sort');
  const progress = pick(sp, 'progress');
  const approval = pick(sp, 'approval');
  const cap = pick(sp, 'cap');
  const bl = pick(sp, 'bl');
  const data = pick(sp, 'data');
  return {
    q: pick(sp, 'q').slice(0, 100),
    client: pick(sp, 'client'),
    campaign: pick(sp, 'campaign'),
    product: pick(sp, 'product'),
    progress: (STATUSES.includes(progress) ? progress : '') as Filters['progress'],
    approval: (APPROVALS.includes(approval) ? approval : '') as Filters['approval'],
    cap: (['live', 'video', 'both'].includes(cap) ? cap : '') as Filters['cap'],
    fmin: numOrNull(pick(sp, 'fmin')),
    fmax: numOrNull(pick(sp, 'fmax')),
    emin: numOrNull(pick(sp, 'emin')),
    emax: numOrNull(pick(sp, 'emax')),
    bl: (['include', 'only'].includes(bl) ? bl : '') as Filters['bl'],
    data: (['stale', 'novideos'].includes(data) ? data : '') as Filters['data'],
    pref: pick(sp, 'pref') === 'only' ? 'only' : '',
    sort: (['followers', 'engagement', 'recent', 'name', 'fee', 'gmv'].includes(sort) ? sort : 'followers') as Filters['sort'],
    dir: pick(sp, 'dir') === 'asc' ? 'asc' : pick(sp, 'dir') === 'desc' ? 'desc' : sort === 'name' ? 'asc' : 'desc',
    view: pick(sp, 'view') === 'list' ? 'list' : 'gallery',
    take: Math.min(Math.max(parseInt(pick(sp, 'take') || '48', 10) || 48, 12), 500),
  };
}

/** Prisma filter for the directory. Engagement filters must all hold on the same engagement. */
export function affiliateWhere(f: Filters, opts: { ignoreBlacklist?: boolean } = {}): Prisma.AffiliateWhereInput {
  const and: Prisma.AffiliateWhereInput[] = [];
  if (f.q) {
    const q = f.q.replace(/^@/, '');
    and.push({
      OR: [
        { handle: { contains: q, mode: 'insensitive' } },
        { displayName: { contains: q, mode: 'insensitive' } },
        { handles: { some: { handle: { contains: q.toLowerCase() } } } },
      ],
    });
  }
  const eng: Prisma.EngagementWhereInput = {};
  if (f.campaign) eng.campaignId = f.campaign;
  if (f.product) eng.products = { some: { productId: f.product } };
  if (f.progress) eng.status = f.progress;
  if (f.client && !f.campaign && !Object.keys(eng).length) {
    // Just a client: anyone in one of its campaigns, plus anyone who signed up for it (form or
    // workbook) even if they're in no campaign yet.
    and.push({ OR: [{ engagements: { some: { campaign: { clientId: f.client } } } }, { recruitments: { some: { clientId: f.client } } }] });
  } else {
    if (f.client) eng.campaign = { clientId: f.client };
    if (Object.keys(eng).length) and.push({ engagements: { some: eng } });
  }
  if (f.approval) {
    and.push({
      OR: [
        { recruitments: { some: { approval: f.approval, ...(f.client ? { clientId: f.client } : {}) } } },
        { engagements: { some: { approval: f.approval, ...(f.client ? { campaign: { clientId: f.client } } : {}) } } },
      ],
    });
  }
  if (f.cap === 'live') and.push({ canLivestream: true });
  if (f.cap === 'video') and.push({ canVideo: true });
  if (f.cap === 'both') and.push({ canLivestream: true, canVideo: true });
  if (f.fmin != null) and.push({ followers: { gte: f.fmin } });
  if (f.fmax != null) and.push({ followers: { lte: f.fmax } });
  if (f.emin != null) and.push({ engagementRate: { gte: f.emin } });
  if (f.emax != null) and.push({ engagementRate: { lte: f.emax } });
  if (!opts.ignoreBlacklist) {
    if (f.bl === '') and.push({ isBlacklisted: false });
    if (f.bl === 'only') and.push({ isBlacklisted: true });
  }
  if (f.data === 'stale') and.push({ enrichmentStatus: { in: ['NEEDS_REFRESH', 'FAILED', 'PENDING'] } });
  if (f.data === 'novideos') and.push({ videos: { none: {} } });
  if (f.pref === 'only') and.push({ preferredAt: { not: null } });
  return and.length ? { AND: and } : {};
}

export function affiliateOrder(f: Filters): Prisma.AffiliateOrderByWithRelationInput[] {
  const nulls = { nulls: 'last' as const };
  switch (f.sort) {
    case 'engagement':
      return [{ engagementRate: { sort: f.dir, ...nulls } }, { handle: 'asc' }];
    case 'recent':
      return [{ lastActivityAt: { sort: f.dir, ...nulls } }, { handle: 'asc' }];
    case 'fee':
      return [{ talentFee: { sort: f.dir, ...nulls } }, { handle: 'asc' }];
    case 'gmv':
      return [{ gmv: { sort: f.dir, ...nulls } }, { handle: 'asc' }];
    case 'name':
      return [{ handle: f.dir }];
    default:
      return [{ followers: { sort: f.dir, ...nulls } }, { handle: 'asc' }];
  }
}

/** Serialize filters back into a query string (drops defaults). */
export function filtersToQuery(f: Partial<Filters>): string {
  const p = new URLSearchParams();
  const def = parseFilters({});
  for (const [k, v] of Object.entries(f)) {
    if (v == null || v === '' || (def as Record<string, unknown>)[k] === v) continue;
    p.set(k, String(v));
  }
  return p.toString();
}
