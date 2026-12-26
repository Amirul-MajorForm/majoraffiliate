// Pure helpers for TikTok handles and links. No network access here.

const HANDLE_RE = /^[a-z0-9._]{1,64}$/;
const TIKTOK_HOSTS = new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vt.tiktok.com', 'vm.tiktok.com']);
const SHORT_HOSTS = new Set(['vt.tiktok.com', 'vm.tiktok.com']);

export type HandleParse =
  | { ok: true; handle: string; fromUrl: boolean; shortLink?: string }
  | { ok: false; error: string };

/** Lowercase, trim, drop a leading @. Returns null when nothing usable is left. */
export function normalizeHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const h = String(raw).normalize('NFKC').trim().replace(/^@+/, '').trim().toLowerCase();
  return HANDLE_RE.test(h) ? h : null;
}

function toUrl(raw: string): URL | null {
  let s = raw.trim();
  if (!/^https?:\/\//i.test(s)) {
    if (/^(www\.|m\.|vt\.|vm\.)?tiktok\.com\//i.test(s)) s = 'https://' + s;
    else return null;
  }
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

export function isTikTokHost(host: string): boolean {
  return TIKTOK_HOSTS.has(host.toLowerCase());
}

export function isShortLink(raw: string): boolean {
  const u = toUrl(raw);
  return !!u && SHORT_HOSTS.has(u.hostname.toLowerCase()) && u.pathname.length > 1;
}

/**
 * Accepts "@name", "name", "https://www.tiktok.com/@name", "tiktok.com/@name?lang=en",
 * a video link (handle taken from the path) or a short link (needs server resolution).
 */
export function parseHandleInput(raw: string): HandleParse {
  const s = (raw ?? '').trim();
  if (!s) return { ok: false, error: 'Paste a handle or a TikTok link.' };
  const u = toUrl(s);
  if (u) {
    if (!isTikTokHost(u.hostname)) return { ok: false, error: 'That link is not on tiktok.com.' };
    if (SHORT_HOSTS.has(u.hostname.toLowerCase())) {
      return { ok: false, error: 'SHORT_LINK' };
    }
    const m = u.pathname.match(/^\/@([^/?#]+)/);
    const h = m ? normalizeHandle(decodeURIComponent(m[1])) : null;
    if (!h) return { ok: false, error: 'Could not find a handle in that link.' };
    return { ok: true, handle: h, fromUrl: true };
  }
  if (/\s/.test(s.replace(/^@/, '').trim())) return { ok: false, error: 'Handles cannot contain spaces.' };
  const h = normalizeHandle(s);
  if (!h) return { ok: false, error: 'Handles use letters, numbers, dots and underscores only.' };
  return { ok: true, handle: h, fromUrl: false };
}

const OTHER_APP = /\b(ig|insta|instagram|fb|facebook|youtube|yt|snapchat|twitter|threads|xhs|lemon8)\b/i;

/**
 * Tidies what someone typed into a form's username question ("TikTok: @name", "name (main account)",
 * "my page is https://www.tiktok.com/@name?_t=1") down to the handle or link. Only when it is clear which
 * account they mean; otherwise the text comes back as typed, so the usual check asks them to fix it.
 */
export function tidyHandleAnswer(raw: string): string {
  const s = raw.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim();
  const links = splitLinks(s).filter((l) => toUrl(l) && isTikTokHost(toUrl(l)!.hostname));
  if (links.length) return links.length === 1 ? links[0] : raw;
  if (/https?:|\.com\//i.test(s) || OTHER_APP.test(s)) return raw;
  const end = (h: string) => h.replace(/\.+$/, ''); // TikTok handles never end in a dot
  const tagged = new Set([...s.matchAll(/(?:^|[\s:(,"'/])@+\s?([a-z0-9._]+)/gi)].map((m) => end(m[1]).toLowerCase()));
  if (tagged.size) return tagged.size === 1 ? [...tagged][0] : raw;
  const bare = s.replace(/^tik\s?tok\s*(user\s?name|handle|id)?\s*[:=-]\s*/i, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/^["']+|["']+$/g, '');
  return end(bare) || raw;
}

export type VideoLink =
  | { kind: 'video'; videoId: string; handle: string | null; url: string; canonicalUrl: string }
  | { kind: 'short'; url: string }
  | { kind: 'invalid'; url: string; error: string };

/** Split a cell or textarea into individual URL-ish tokens. Handles newlines, spaces, commas, semicolons. */
export function splitLinks(text: string | null | undefined): string[] {
  if (!text) return [];
  const parts = String(text)
    .split(/[\s,;]+/)
    .map((p) => p.trim().replace(/^[<("']+|[>)"'.]+$/g, ''))
    .filter(Boolean);
  // Re-join tokens that are not links onto nothing: keep only things that look like URLs or tiktok hosts
  // "@/video/123" (handle left out) shows up in some sheets; keep it so the importer can fill in the handle.
  return parts.filter((p) => /^https?:\/\//i.test(p) || /^(www\.|m\.|vt\.|vm\.)?tiktok\.com/i.test(p) || /^@[\w.-]*\/video\/\d{8,}/.test(p));
}

export function canonicalVideoUrl(handle: string | null, videoId: string): string {
  return handle ? `https://www.tiktok.com/@${handle}/video/${videoId}` : `https://www.tiktok.com/video/${videoId}`;
}

/**
 * The post link to send to the Apify actor. It rejects links without the creator's handle
 * (tiktok.com/video/ID), so add the handle we know from the video or its affiliate.
 */
export function actorPostUrl(v: { videoId: string | null; canonicalUrl: string | null; authorHandle?: string | null; affiliate?: { handle: string } | null }): string | null {
  const handle = (v.authorHandle ?? v.affiliate?.handle ?? '').replace(/^@/, '').trim();
  if (v.videoId && handle) return canonicalVideoUrl(handle, v.videoId);
  return v.canonicalUrl && v.canonicalUrl.includes('/@') ? v.canonicalUrl : null;
}

/** Classify one link. Strips tracking parameters. Short links need resolveShortLink on the server. */
export function parseVideoLink(raw: string): VideoLink {
  const url = raw.trim();
  const u = toUrl(url);
  if (!u) return { kind: 'invalid', url, error: 'Not a link.' };
  if (!isTikTokHost(u.hostname)) return { kind: 'invalid', url, error: 'Not a TikTok link.' };
  if (SHORT_HOSTS.has(u.hostname.toLowerCase())) {
    if (!/^\/[A-Za-z0-9_-]{5,}\/?$/.test(u.pathname)) return { kind: 'invalid', url, error: 'Short link is incomplete.' };
    return { kind: 'short', url: `https://${u.hostname.toLowerCase()}${u.pathname.replace(/\/?$/, '/')}` };
  }
  const m = u.pathname.match(/^\/(?:@([^/]*)\/)?(?:video|photo)\/(\d{8,25})/);
  if (m) {
    const handle = m[1] ? normalizeHandle(decodeURIComponent(m[1])) : null;
    return { kind: 'video', videoId: m[2], handle, url, canonicalUrl: canonicalVideoUrl(handle, m[2]) };
  }
  const embed = u.pathname.match(/^\/(?:embed\/v2|player\/v1)\/(\d{8,25})/);
  if (embed) return { kind: 'video', videoId: embed[1], handle: null, url, canonicalUrl: canonicalVideoUrl(null, embed[1]) };
  if (/^\/@[^/]+\/?$/.test(u.pathname)) return { kind: 'invalid', url, error: 'This is a profile link, not a video.' };
  return { kind: 'invalid', url, error: 'No video ID in this link.' };
}

/** Key used to deduplicate a link before it is resolved. */
export function normalizedUrlKey(raw: string): string {
  const u = toUrl(raw);
  if (!u) return raw.trim().toLowerCase();
  return `${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
}

export function profileUrl(handle: string): string {
  return `https://www.tiktok.com/@${handle}`;
}

/** Official TikTok Embed Player URL. */
export function embedPlayerUrl(videoId: string): string {
  return `https://www.tiktok.com/player/v1/${videoId}?music_info=1&description=1&autoplay=0&rel=0`;
}
