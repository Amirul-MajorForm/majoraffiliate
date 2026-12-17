import { describe, expect, it } from 'vitest';
import { normalizeHandle, parseHandleInput, parseVideoLink, splitLinks } from '@/lib/tiktok';
import { parseOrResolve } from '@/lib/resolve';

describe('handle input', () => {
  it('accepts @username, username and profile links in any casing', () => {
    for (const input of ['@Some.Creator', 'some.creator', ' https://www.tiktok.com/@some.creator?lang=en ', 'tiktok.com/@Some.Creator', 'https://m.tiktok.com/@some.creator/video/7400000000000000001']) {
      const p = parseHandleInput(input);
      expect(p.ok && p.handle).toBe('some.creator');
    }
  });
  it('rejects junk with a plain reason', () => {
    expect(parseHandleInput('').ok).toBe(false);
    expect(parseHandleInput('two words').ok).toBe(false);
    expect(parseHandleInput('https://instagram.com/@someone').ok).toBe(false);
    expect(normalizeHandle('@@')).toBeNull();
  });
  it('opens short profile links on the server', async () => {
    const r = await parseOrResolve('https://vt.tiktok.com/ZSabc/', async () => ({ ok: true, handle: 'short.creator' }));
    expect(r).toEqual({ ok: true, handle: 'short.creator' });
    const bad = await parseOrResolve('vt.tiktok.com/ZSabc/', async () => ({ ok: false, error: 'nope' }));
    expect(bad.ok).toBe(false);
  });
});

describe('video links', () => {
  it('splits several links in one cell, on new lines, spaces or commas', () => {
    const cell = 'https://www.tiktok.com/@a/video/7400000000000000001\nhttps://vt.tiktok.com/ZSfx0001/ , https://vm.tiktok.com/ZMabc/;not-a-link';
    expect(splitLinks(cell)).toEqual(['https://www.tiktok.com/@a/video/7400000000000000001', 'https://vt.tiktok.com/ZSfx0001/', 'https://vm.tiktok.com/ZMabc/']);
  });
  it('keeps handle-less "@/video/ID" links for the importer', () => {
    expect(splitLinks('@/video/7400000000000000009')).toEqual(['@/video/7400000000000000009']);
  });
  it('classifies full, short and invalid links', () => {
    const full = parseVideoLink('https://www.tiktok.com/@Some.Creator/video/7400000000000000001?is_from_webapp=1&sender_device=pc');
    expect(full).toMatchObject({ kind: 'video', videoId: '7400000000000000001', handle: 'some.creator' });
    expect(parseVideoLink('https://vt.tiktok.com/ZSfx0001/').kind).toBe('short');
    expect(parseVideoLink('https://www.tiktok.com/@some.creator').kind).toBe('invalid');
    expect(parseVideoLink('https://youtube.com/watch?v=1').kind).toBe('invalid');
  });
});
