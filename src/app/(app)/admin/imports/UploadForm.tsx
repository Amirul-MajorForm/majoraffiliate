'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';

export function UploadForm({ clients }: { clients: string[] }) {
  const router = useRouter();
  const [client, setClient] = useState('');
  const [guessed, setGuessed] = useState(false);
  const [personal, setPersonal] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Suggest the client whose name is in the file name (e.g. "Mentholatum_Affiliates.xlsx"), only if the box is empty.
  function pick(f: File | null) {
    setFile(f);
    if (!f || (client.trim() && !guessed)) return;
    const base = f.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    const hit = [...clients].sort((a, b) => b.length - a.length).find((c) => base.includes(c.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()));
    setClient(hit ?? '');
    setGuessed(!!hit);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setErr(''); setBusy(true);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('clientName', client.trim());
    fd.set('includePersonal', String(personal));
    try {
      const r = await api<{ id: string; sameFileAppliedAt: string | null }>('/api/imports', { form: fd });
      router.push(`/admin/imports/${r.id}${r.sameFileAppliedAt ? '?again=1' : ''}`);
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <label className="field">
        <span className="lbl">Client</span>
        <input className="input" list="client-list" value={client} onChange={(e) => { setClient(e.target.value); setGuessed(false); }} placeholder="Type or pick the client this workbook is for" required />
        <datalist id="client-list">{clients.map((c) => <option key={c} value={c} />)}</datalist>
        <span className="help">{guessed ? `Picked from the file name. Check it's right. ` : ''}Everything in the workbook is filed under this client. A new name creates the client.</span>
      </label>
      <label className="field">
        <span className="lbl">Workbook (.xlsx)</span>
        <input className="input" style={{ paddingTop: 5 }} type="file" accept=".xlsx" onChange={(e) => pick(e.target.files?.[0] ?? null)} required />
      </label>
      <label className="row small" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} style={{ marginTop: 2 }} />
        <span>Import names, WhatsApp numbers and delivery addresses. <span className="muted">They show only on each creator's profile, never in lists or search, and every view is logged. While login is off, anyone with the link can see them. Untick to leave them out.</span></span>
      </label>
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      <div><button className="btn pri" disabled={busy || !file || !client.trim()}><Icon name="upload" size={14} />{busy ? 'Reading workbook…' : 'Upload and preview'}</button></div>
    </form>
  );
}
