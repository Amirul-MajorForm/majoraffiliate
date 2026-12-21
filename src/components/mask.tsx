// "Hide brand names" on the client view. Works on the server and in the browser (no hooks).
// Each name is swapped for x's of the same length before it reaches the page, then blurred,
// so the real name isn't in the page source either.
import type { ReactNode } from 'react';

function pattern(names: string[]): RegExp | null {
  const words = new Set<string>();
  for (const n of names) {
    const name = n.trim();
    if (!name) continue;
    words.add(name);
    words.add(name.replace(/\s+/g, '')); // #brandname hashtags
    const first = name.split(/\s+/)[0];
    if (first.length >= 5) words.add(first); // "Blackmores Singapore" -> "Blackmores"
  }
  const list = [...words].filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
  if (!list.length) return null;
  return new RegExp(`(${list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
}

export const BLOCK = '\u2588';

/** Plain-text version: each name becomes x's (or `ch`) of the same length. */
export function maskText(text: string, names: string[] | undefined, ch = 'x'): string {
  const re = names?.length ? pattern(names) : null;
  return re ? text.replace(re, (m) => ch.repeat(m.length)) : text;
}

/**
 * For text masked on the server with BLOCK (so the names never reach the browser): shows each
 * run of blocks as a blurred patch.
 */
export function Blocks({ text }: { text: string | null | undefined }): ReactNode {
  if (!text || !text.includes(BLOCK)) return text ?? null;
  return text.split(/(\u2588+)/).map((p, i) => (i % 2 ? <span key={i} className="masked" title="Brand name hidden">{'x'.repeat(p.length)}</span> : p));
}

/** Text with each brand name replaced by a blurred block. */
export function Masked({ text, names }: { text: string | null | undefined; names?: string[] }): ReactNode {
  if (!text) return text ?? null;
  const re = names?.length ? pattern(names) : null;
  if (!re) return text;
  const parts = text.split(re);
  return parts.map((p, i) => (i % 2 ? <span key={i} className="masked" title="Brand name hidden">{'x'.repeat(p.length)}</span> : p));
}
