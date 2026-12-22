// Shared by server pages and browser components, so no Node modules here.

/** What to put in <img src> for a saved creator: our route, which serves the saved copy or TikTok's link. */
export function avatarSrc(a: { id: string; avatarUrl: string | null }): string | null {
  if (!a.avatarUrl) return null;
  // The version changes with the link, so a new photo isn't hidden behind the browser's cache.
  let h = 5381;
  for (let i = 0; i < a.avatarUrl.length; i++) h = ((h << 5) + h + a.avatarUrl.charCodeAt(i)) >>> 0;
  return `/api/affiliates/${a.id}/avatar?v=${h.toString(36)}`;
}
