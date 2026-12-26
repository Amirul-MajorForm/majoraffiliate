'use client';
import { useRef, useState } from 'react';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';
import { shrinkImage } from '@/components/shrink-image';
import { formImageSrc } from '@/lib/forms-shared';

/** Add, change or remove the photo shown with a question. */
export function QuestionPhoto({ image, onChange }: { image?: string; onChange: (id: string | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function upload(file: File) {
    setBusy(true); setErr('');
    try {
      const form = new FormData();
      form.append('file', await shrinkImage(file, 1600), 'photo.jpg');
      onChange((await api<{ id: string }>('/api/form-images', { form })).id);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="row wrap" style={{ gap: 8 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image ? <img src={formImageSrc(image)} alt="" className="fb-thumb" /> : null}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
      <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}><Icon name="upload" size={12} />{busy ? 'Uploading…' : image ? 'Change photo' : 'Add photo'}</button>
      {image && !busy ? <button type="button" className="btn sm" onClick={() => onChange(undefined)}>Remove photo</button> : null}
      {err ? <span className="small" style={{ color: 'var(--bad)' }} role="alert">{err}</span> : null}
    </div>
  );
}
