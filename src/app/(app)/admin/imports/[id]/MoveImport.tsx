'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import type { MoveSummary } from '@/lib/import-move';

/** For an import applied under the wrong client: move what it created to another client. */
export function MoveImport({ id, current, clients }: { id: string; current: string; clients: string[] }) {
  const router = useRouter();
  const others = clients.filter((c) => c !== current);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<MoveSummary | null>(null);

  async function move() {
    if (!to.trim()) return;
    if (!confirm(`Move what this import added from ${current} to ${to.trim()}?`)) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ summary: MoveSummary }>(`/api/imports/${id}/move`, { body: { client: to.trim() } });
      setDone(r.summary);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="notice info" role="status">
        Moved to {done.to}: {done.campaignsMoved + done.campaignsMerged} campaign{done.campaignsMoved + done.campaignsMerged === 1 ? '' : 's'} with their creators and videos, and {done.signupsMoved + done.signupsAlreadyThere} sign-up{done.signupsMoved + done.signupsAlreadyThere === 1 ? '' : 's'}.
        {done.campaignsKept ? ` ${done.campaignsKept} campaign${done.campaignsKept === 1 ? '' : 's'} already belonged to ${done.from} before this import, so ${done.campaignsKept === 1 ? 'it stayed' : 'they stayed'}.` : ''}
      </div>
    );
  }
  return (
    <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="grow small">Imported under <b>{current}</b>. Wrong client?</span>
        {open ? null : <button type="button" className="btn sm" onClick={() => setOpen(true)}>Move to another client</button>}
      </div>
      {open ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <input className="input" style={{ maxWidth: 260 }} list="move-client-list" placeholder="Client name" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Move to client" />
          <datalist id="move-client-list">{others.map((c) => <option key={c} value={c} />)}</datalist>
          <button type="button" className="btn pri sm" disabled={busy || !to.trim()} onClick={move}>{busy ? 'Moving…' : 'Move'}</button>
          <button type="button" className="btn sm" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
          <span className="help" style={{ flexBasis: '100%' }}>Moves the campaigns, creators, videos and sign-ups this import added. Anything {current} had before stays with {current}.</span>
        </div>
      ) : null}
      {err ? <div className="notice error" role="alert">{err}</div> : null}
    </section>
  );
}
