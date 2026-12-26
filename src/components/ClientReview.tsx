'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from './client-fetch';
import { clientAnswer } from '@/lib/client-review';

export type SendResult = { count: number; skipped: { handle: string; reason: string }[]; clients: { id: string; name: string; hasLink: boolean }[] };
export type ClientFields = { clientSharedAt: Date | string | null; clientDecision: string | null; clientNote: string | null };

export function ClientAnswer({ e }: { e: ClientFields }) {
  const a = clientAnswer(e);
  return <span><span className={`pill t-${a.tone}`}>{a.label}</span>{e.clientNote ? <span className="xs muted" style={{ display: 'block', marginTop: 3, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{e.clientNote}</span> : null}</span>;
}

/** Send one creator on a campaign to the client, or take them off the client's page. */
export function ClientSend({ id, e }: { id: string; e: ClientFields }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const sent = !!e.clientSharedAt;
  async function toggle() {
    if (sent && !confirm('Take this creator off the client\'s page?')) return;
    setBusy(true);
    try {
      const r = await api<SendResult>('/api/client-review', { body: { share: !sent, engagementIds: [id] } });
      if (r.skipped.length) alert(`Not sent: ${r.skipped[0].reason}.`);
      else if (!sent && r.clients.some((c) => !c.hasLink)) alert('Sent. This client has no live link yet: make one with "Client view" on the client\'s page.');
      router.refresh();
    } catch (x) { alert((x as Error).message); }
    setBusy(false);
  }
  return (
    <span className="row" style={{ gap: 6 }}>
      {sent || e.clientDecision ? <ClientAnswer e={e} /> : null}
      <button type="button" className="btn sm" disabled={busy} onClick={toggle}>{sent ? 'Remove' : 'Send to client'}</button>
    </span>
  );
}
