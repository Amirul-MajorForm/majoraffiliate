'use client';
import { useEffect, useState } from 'react';
import { api } from '@/components/client-fetch';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { ago, date } from '@/lib/format';

type Share = { id: string; token: string; label: string | null; createdAt: string; revokedAt: string | null; lastViewedAt: string | null; viewCount: number };

/** Links a client opens to see their campaigns and approve creators. Made and switched off by the team. */
export function ClientShare({ clientId, clientName }: { clientId: string; clientName: string }) {
  const [open, setOpen] = useState(false);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [loginOff, setLoginOff] = useState(false);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (!open) return;
    api<{ shares: Share[]; loginOff: boolean }>(`/api/clients/${clientId}/shares`)
      .then((r) => { setShares(r.shares); setLoginOff(r.loginOff); })
      .catch((e) => setErr((e as Error).message));
  }, [open, clientId]);

  const url = (s: Share) => `${window.location.origin}/c/${s.token}`;
  async function create() {
    setBusy(true); setErr('');
    try {
      const r = await api<{ shares: Share[] }>(`/api/clients/${clientId}/shares`, { body: { label: label.trim() || undefined } });
      setShares(r.shares); setLabel('');
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function revoke(s: Share) {
    if (!confirm('Switch this link off? Anyone using it will lose access straight away. You can make a new link after.')) return;
    setBusy(true); setErr('');
    try {
      await api(`/api/shares/${s.id}`, { method: 'DELETE' });
      setShares((cur) => cur?.map((x) => (x.id === s.id ? { ...x, revokedAt: new Date().toISOString() } : x)) ?? cur);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function copy(s: Share) {
    try { await navigator.clipboard.writeText(url(s)); setCopied(s.id); setTimeout(() => setCopied(''), 2000); } catch { prompt('Copy this link:', url(s)); }
  }
  const live = shares?.filter((s) => !s.revokedAt) ?? [];
  const off = shares?.filter((s) => s.revokedAt) ?? [];

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}><Icon name="link" size={14} />Client view</button>
      {open ? (
        <Dialog title={`Client view for ${clientName}`} onClose={() => setOpen(false)} width={620}>
          <p className="small muted" style={{ margin: 0 }}>
            A page for the client: campaign filters, totals, top creators and the videos. Creators you send to the client also show here with their progress, and anyone with this link can approve or decline them. Clients see TikTok handles and public stats only. No names, WhatsApp numbers, addresses or team notes.
          </p>
          {loginOff ? (
            <div className="notice warn small">
              Login is off for the team app, so anyone who opens the main address sees everything, including personal details. Turn login on (Railway variable REQUIRE_LOGIN=true) before you send a client their link.
            </div>
          ) : null}
          {err ? <div className="notice error small">{err}</div> : null}
          {!shares ? <div className="sk" style={{ height: 60 }} /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {live.length ? live.map((s) => (
                <div key={s.id} className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <strong className="grow small">{s.label || 'Client link'}</strong>
                    <span className="xs muted">Made {date(s.createdAt)} · {s.viewCount ? `opened ${s.viewCount}× · last ${ago(s.lastViewedAt)}` : 'not opened yet'}</span>
                  </div>
                  <input className="input" readOnly value={url(s)} onFocus={(e) => e.target.select()} aria-label="Client link" />
                  <div className="row wrap" style={{ gap: 6 }}>
                    <button className="btn sm pri" onClick={() => copy(s)}><Icon name={copied === s.id ? 'check' : 'link'} size={12} />{copied === s.id ? 'Copied' : 'Copy link'}</button>
                    <a className="btn sm" href={`/c/${s.token}`} target="_blank" rel="noopener noreferrer"><Icon name="external" size={12} />Open as the client</a>
                    <span className="grow" />
                    <button className="btn sm danger" onClick={() => revoke(s)} disabled={busy}>Switch off</button>
                  </div>
                </div>
              )) : <div className="empty" style={{ padding: 14 }}>No live link yet. Make one below.</div>}
              <div className="row wrap" style={{ gap: 6 }}>
                <input className="input grow" placeholder="Label, e.g. Brand team (optional)" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && create()} />
                <button className="btn pri" onClick={create} disabled={busy}><Icon name="plus" size={14} />New link</button>
              </div>
              {off.length ? <div className="xs muted">{off.length} switched-off link{off.length === 1 ? '' : 's'} kept for the record.</div> : null}
            </div>
          )}
        </Dialog>
      ) : null}
    </>
  );
}
