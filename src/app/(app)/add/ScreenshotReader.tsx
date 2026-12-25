'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';

type Profile = { isProfile: boolean; handle: string | null; displayName: string | null; followersText: string | null; note: string | null };
type Saved = { id: string; created: boolean };
type Item = { key: string; name: string; state: 'reading' | 'done' | 'error'; profile?: Profile; error?: string; saving?: boolean; saved?: Saved; saveError?: string };

const MAX_FILES = 10;
const MAX_EDGE = 1568; // larger images are scaled down by the API anyway, so shrink first: faster upload, same result

/** Shrinks a screenshot in the browser and returns it as a JPEG. Falls back to the original file if the browser can't. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    return blob ?? file;
  } catch {
    return file;
  }
}

export function ScreenshotReader({ enabled, onPick }: { enabled: boolean; onPick: (handle: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = items.some((i) => i.state === 'reading');
  const savable = items.filter((i) => i.state === 'done' && i.profile?.handle && !i.saved && !i.saving);

  /**
   * Save straight from the list, staying on this page. Saved without waiting for a TikTok lookup:
   * the profile is queued and the scheduler fills in followers and photo in the background.
   */
  async function save(key: string) {
    const item = items.find((i) => i.key === key);
    const handle = item?.profile?.handle;
    if (!handle) return;
    setItems((cur) => cur.map((i) => (i.key === key ? { ...i, saving: true, saveError: undefined } : i)));
    try {
      const r = await api<Saved>('/api/affiliates', { body: { input: handle, manual: true } });
      setItems((cur) => cur.map((i) => (i.key === key ? { ...i, saving: false, saved: { id: r.id, created: r.created } } : i)));
    } catch (ex) {
      setItems((cur) => cur.map((i) => (i.key === key ? { ...i, saving: false, saveError: (ex as Error).message } : i)));
    }
  }
  async function saveAll() {
    for (const i of savable) await save(i.key);
  }

  async function read(list: FileList | File[]) {
    setErr('');
    const files = Array.from(list).filter((f) => f.type.startsWith('image/'));
    if (!files.length) { setErr('Drop image files (PNG or JPG screenshots).'); return; }
    if (files.length > MAX_FILES) setErr(`Only the first ${MAX_FILES} screenshots were read.`);
    const batch = files.slice(0, MAX_FILES).map((f, i) => ({ file: f, key: `${Date.now()}-${i}` }));
    setItems(batch.map((b) => ({ key: b.key, name: b.file.name, state: 'reading' })));
    // One at a time keeps each upload small and the cost predictable.
    for (const b of batch) {
      try {
        const blob = await shrink(b.file);
        const form = new FormData();
        form.set('file', blob, b.file.name);
        const r = await api<{ profile: Profile }>('/api/affiliates/screenshot', { form });
        setItems((cur) => cur.map((i) => (i.key === b.key ? { ...i, state: 'done', profile: r.profile } : i)));
      } catch (ex) {
        setItems((cur) => cur.map((i) => (i.key === b.key ? { ...i, state: 'error', error: (ex as Error).message } : i)));
      }
    }
  }

  if (!enabled) {
    return <div className="notice info"><Icon name="alert" size={14} />Reading handles from screenshots turns on once ANTHROPIC_API_KEY is added in Railway Variables.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        className={`shot-drop${over ? ' over' : ''}`}
        role="button"
        tabIndex={0}
        aria-disabled={busy}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !busy) { e.preventDefault(); inputRef.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) read(e.dataTransfer.files); }}
        onPaste={(e) => { if (!busy && e.clipboardData.files.length) read(e.clipboardData.files); }}
      >
        <Icon name="upload" size={16} />
        <div>
          <div style={{ fontWeight: 600 }}>{busy ? 'Reading screenshots…' : 'Or drop profile screenshots here'}</div>
          <div className="xs muted">Up to {MAX_FILES} at once. We read the @handle, then you check it before saving. Screenshots are not stored.</div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => { if (e.target.files?.length) read(e.target.files); e.target.value = ''; }}
        />
      </div>
      {err ? <div className="notice warn small">{err}</div> : null}
      {savable.length > 1 ? (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn pri sm" onClick={saveAll}>Save all {savable.length}</button>
        </div>
      ) : null}
      {items.length ? (
        <ul className="shot-list">
          {items.map((i) => (
            <li key={i.key}>
              <div className="grow" style={{ minWidth: 0 }}>
                {i.state === 'reading' ? <div className="small muted">Reading {i.name}…</div> : null}
                {i.state === 'error' ? <><div className="small" style={{ fontWeight: 600 }}>{i.name}</div><div className="xs" style={{ color: 'var(--bad)' }}>{i.error}</div></> : null}
                {i.state === 'done' && i.profile ? (
                  <>
                    <div className="small" style={{ fontWeight: 700 }}>{i.profile.handle ? `@${i.profile.handle}` : 'No handle found'}</div>
                    <div className="xs muted">
                      {[i.profile.displayName, i.profile.followersText ? `${i.profile.followersText} followers` : null].filter(Boolean).join(' · ') || i.name}
                    </div>
                    {!i.profile.isProfile ? <div className="xs" style={{ color: 'var(--warn)' }}>This doesn&apos;t look like a TikTok profile.</div> : null}
                    {i.profile.note ? <div className="xs muted">{i.profile.note}</div> : null}
                    {i.saved ? (
                      <div className="xs" style={{ color: 'var(--good)' }}>
                        {i.saved.created ? 'Saved. Followers and photo fill in shortly.' : 'Already in the directory, nothing new created.'}{' '}
                        <Link href={`/affiliates/${i.saved.id}`}>Open profile</Link>
                      </div>
                    ) : null}
                    {i.saveError ? <div className="xs" style={{ color: 'var(--bad)' }}>{i.saveError}</div> : null}
                  </>
                ) : null}
              </div>
              {i.state === 'done' && i.profile?.handle && !i.saved ? (
                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  <button type="button" className="btn sm" onClick={() => onPick(i.profile!.handle!)}>Preview</button>
                  <button type="button" className="btn pri sm" onClick={() => save(i.key)} disabled={i.saving}>{i.saving ? 'Saving…' : 'Save'}</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
