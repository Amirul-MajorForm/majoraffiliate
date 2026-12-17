// Server-side network helpers for TikTok links. Only tiktok.com hosts are ever fetched.
import { isTikTokHost, normalizeHandle, parseHandleInput, parseVideoLink, type VideoLink } from './tiktok';

const UA = 'Mozilla/5.0 (compatible; MajorFormAffiliates/1.0)';
const TIMEOUT = 8000;

async function fetchWithTimeout(url: string, init: RequestInit = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, headers: { 'user-agent': UA, ...(init.headers ?? {}) } });
  } finally {
    clearTimeout(t);
  }
}

/** Follows a vt./vm.tiktok.com short link to the full video link. Never leaves tiktok.com. */
export async function resolveShortLink(url: string): Promise<VideoLink> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    let res: Response;
    try {
      res = await fetchWithTimeout(current, { redirect: 'manual', method: 'GET' });
    } catch {
      return { kind: 'invalid', url, error: 'Could not reach TikTok to open the short link. Try again later.' };
    }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = new URL(loc, current);
      if (!isTikTokHost(next.hostname)) return { kind: 'invalid', url, error: 'Short link points outside TikTok.' };
      const parsed = parseVideoLink(next.toString());
      if (parsed.kind === 'video') return { ...parsed, url };
      current = next.toString();
      continue;
    }
    if (res.status === 404) return { kind: 'invalid', url, error: 'TikTok says this short link does not exist.' };
    break;
  }
  return { kind: 'invalid', url, error: 'Short link did not lead to a video.' };
}

export type OEmbed = { title?: string; author_unique_id?: string; author_name?: string; thumbnail_url?: string };

/** TikTok oEmbed: free, no key. Gives caption, author and a cover image. null when unavailable. */
export async function oembed(canonicalUrl: string): Promise<{ ok: true; data: OEmbed } | { ok: false; unavailable: boolean; error: string }> {
  try {
    const res = await fetchWithTimeout(`https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`);
    if (res.status === 400 || res.status === 404) return { ok: false, unavailable: true, error: 'Removed, private or not embeddable.' };
    if (!res.ok) return { ok: false, unavailable: false, error: `TikTok answered ${res.status}.` };
    return { ok: true, data: (await res.json()) as OEmbed };
  } catch {
    return { ok: false, unavailable: false, error: 'Could not reach TikTok.' };
  }
}

/** Follows a short link and returns the creator handle it leads to (a profile or one of their videos). */
export async function resolveShortProfile(url: string): Promise<{ ok: true; handle: string } | { ok: false; error: string }> {
  let current = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  for (let hop = 0; hop < 5; hop++) {
    let res: Response;
    try {
      res = await fetchWithTimeout(current, { redirect: 'manual', method: 'GET' });
    } catch {
      return { ok: false, error: 'Could not reach TikTok to open the short link. Try again, or paste the @handle.' };
    }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = new URL(loc, current);
      if (!isTikTokHost(next.hostname)) return { ok: false, error: 'Short link points outside TikTok.' };
      const m = next.pathname.match(/^\/@([^/?#]+)/);
      const h = m ? normalizeHandle(decodeURIComponent(m[1])) : null;
      if (h) return { ok: true, handle: h };
      current = next.toString();
      continue;
    }
    break;
  }
  return { ok: false, error: 'That short link did not lead to a TikTok profile. Paste the @handle instead.' };
}

/** Handle input for the Add affiliate form: @name, name, a profile link, or a short link (opened on the server). */
export async function parseOrResolve(input: string, resolver = resolveShortProfile): Promise<{ ok: true; handle: string } | { ok: false; error: string }> {
  const p = parseHandleInput(input);
  if (p.ok) return { ok: true, handle: p.handle };
  if (p.error !== 'SHORT_LINK') return p;
  return resolver(input);
}
