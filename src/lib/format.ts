export const DASH = '\u2014';

export function compact(n: number | bigint | null | undefined): string {
  if (n == null) return DASH;
  const v = Number(n);
  if (!Number.isFinite(v)) return DASH;
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (Math.abs(v) >= 1e4) return `${(v / 1e3).toFixed(1)}K`;
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return String(Math.round(v));
}

export function pct(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `${n.toFixed(digits)}%`;
}

export function date(d: Date | string | null | undefined): string {
  if (!d) return DASH;
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return DASH;
  return x.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

export function dateTime(d: Date | string | null | undefined): string {
  if (!d) return DASH;
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return DASH;
  return x.toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });
}

export function ago(d: Date | string | null | undefined, now = new Date()): string {
  if (!d) return 'never';
  const s = Math.round((now.getTime() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return date(d);
}

/** Reads a typed amount: "1200", "$1,200", "S$1.5k", "2m". null when blank, undefined when it isn't an amount. */
export function parseMoney(s: string): number | null | undefined {
  const t = s.trim().toLowerCase().replace(/^(s\$|sgd|\$)\s*/, '').replace(/,/g, '');
  if (!t) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*([km]?)$/);
  if (!m) return undefined;
  const n = Math.round(parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) * 100) / 100;
  return n <= MAX_MONEY ? n : undefined;
}
export const MAX_MONEY = 1e9;
export const money = (n: number | null | undefined) => (n == null ? DASH : `$${n.toLocaleString('en-SG', { maximumFractionDigits: 2 })}`);

export function initials(name: string | null | undefined, handle: string): string {
  const src = (name && name.trim()) || handle;
  const parts = src.replace(/[._]/g, ' ').split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase() || '?';
}

export const STATUS_LABEL: Record<string, string> = {
  SHORTLISTED: 'Shortlisted',
  CONTACTED: 'Contacted',
  ARRANGE_DELIVERY: 'Arrange for delivery',
  PENDING_CONTENT: 'Pending content',
  CONTENT_POSTED: 'Content posted',
  DECLINED: 'Declined',
  DROPPED: 'Dropped',
};

export const APPROVAL_LABEL: Record<string, string> = {
  APPROVED: 'Approved',
  NOT_APPROVED: 'Not approved',
  PENDING: 'Pending',
};

export function statusTone(s: string): string {
  switch (s) {
    case 'CONTENT_POSTED':
      return 'good';
    case 'PENDING_CONTENT':
      return 'warn';
    case 'CONTACTED':
    case 'ARRANGE_DELIVERY':
      return 'info';
    case 'DECLINED':
    case 'DROPPED':
      return 'neutral';
    default:
      return 'neutral';
  }
}

/** When the newest video stats were fetched, for "Stats from …" labels. null when none have stats yet. */
export function latest(videos: { metricsAt: Date | null }[]): string | null {
  const t = Math.max(0, ...videos.map((v) => v.metricsAt?.getTime() ?? 0));
  return t ? dateTime(new Date(t)) : null;
}
