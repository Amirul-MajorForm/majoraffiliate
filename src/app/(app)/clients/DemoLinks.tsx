'use client';
import { useEffect, useState } from 'react';
import { api } from '@/components/client-fetch';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { ago, date } from '@/lib/format';

type Share = { id: string; token: string; title: string | null; clientIds: string[]; label: string | null; createdAt: string; revokedAt: string | null; lastViewedAt: string | null; viewCount: number };
type ClientOpt = { id: string; name: string; videos: number };

/**
 * Demo client for pitches: the real videos of the clients picked here, shown under a made-up
 * brand name. Prospects can hide the real brand names with the button on the page.
 */
export function DemoLinks({ clients }: { clients: ClientOpt[] }) {
  const [open, setOpen] = useState(false);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [loginOff, setLoginOff] = useState(false);
  const [title, setTitle] = useState('Sample brand');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (!open) return;
    api<{ shares: Share[]; loginOff: boolean }>('/api/shares')
      .then((r) => { setShares(r.shares); setLoginOff(r.loginOff); })
      .catch((e) => setErr((e as Error).message));
  }, [open]);

  const name = new Map(clients.map((c) => [c.id, c.name]));
  const path = (s: Share, blur = true) => `/c/${s.token}${blur ? '?blur=1' : ''}`;
  async function create() {
    setBusy(true); setErr('');
    try {
      const r = await api<{ shares: Share[] }>('/api/shares', { body: { title: title.trim() || undefined, clientIds: picked } });
      setShares(r.shares); setPicked([]);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function revoke(s: Share) {
    if (!confirm('Switch this demo link off? Anyone using it loses access straight away.')) return;
    setBusy(true); setErr('');
    try {
      await api(`/api/shares/${s.id}`, { method: 'DELETE' });
      setShares((cur) => cur?.map((x) => (x.id === s.id ? { ...x, revokedAt: new Date().toISOString() } : x)) ?? cur);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function copy(s: Share) {
    const url = window.location.origin + path(s);
    try { await navigator.clipboard.writeText(url); setCopied(s.id); setTimeout(() => setCopied(''), 2000); } catch { prompt('Copy this link:', url); }
  }
  const live = shares?.filter((s) => !s.revokedAt) ?? [];
  const withVideos = clients.filter((c) => c.videos > 0);

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}><Icon name="eye" size={14} />Demo client</button>
      {open ? (
        <Dialog title="Demo client for pitches" onClose={() => setOpen(false)} width={640}>
          <p className="small muted" style={{ margin: 0 }}>
            A client view that pulls the real videos and stats from the clients you pick, under a made-up brand name. The links open with brand names hidden; the &ldquo;Show brand names&rdquo; button at the top right switches them back on. Video covers can still show products, so pick videos you&apos;re happy to show.
          </p>
          {loginOff ? <div className="notice warn small">Login is off for the team app. Anyone who opens the main address sees everything, so turn login on (REQUIRE_LOGIN=true) before sending this link outside the team.</div> : null}
          {err ? <div className="notice error small">{err}</div> : null}
          {!shares ? <div className="sk" style={{ height: 60 }} /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {live.map((s) => (
                <div key={s.id} className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <strong className="grow small">{s.title}</strong>
                    <span className="xs muted">Made {date(s.createdAt)} · {s.viewCount ? `opened ${s.viewCount}× · last ${ago(s.lastViewedAt)}` : 'not opened yet'}</span>
                  </div>
                  <div className="xs muted">Videos from {s.clientIds.map((id) => name.get(id) ?? 'a removed client').join(', ')}</div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <button className="btn sm pri" onClick={() => copy(s)}><Icon name={copied === s.id ? 'check' : 'link'} size={12} />{copied === s.id ? 'Copied' : 'Copy link'}</button>
                    <a className="btn sm" href={path(s)} target="_blank" rel="noopener noreferrer"><Icon name="external" size={12} />Open demo</a>
                    <span className="grow" />
                    <button className="btn sm danger" onClick={() => revoke(s)} disabled={busy}>Switch off</button>
                  </div>
                </div>
              ))}
              <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong className="small">New demo link</strong>
                <label className="field"><span className="lbl">Brand name shown</span><input className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
                <div className="lbl">Use videos from</div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {withVideos.length ? withVideos.map((c) => (
                    <label key={c.id} className="chip" aria-pressed={picked.includes(c.id)} style={{ cursor: 'pointer' }}>
                      <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))} style={{ marginRight: 6 }} />
                      {c.name} ({c.videos})
                    </label>
                  )) : <span className="xs muted">No client has videos yet.</span>}
                </div>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn pri" onClick={create} disabled={busy || !picked.length}><Icon name="plus" size={14} />Make demo link</button>
                </div>
              </div>
              <div className="xs muted">Want one with no real videos at all? <a href="/c/demo" target="_blank" rel="noopener noreferrer">Open the made-up sample</a>.</div>
            </div>
          )}
        </Dialog>
      ) : null}
    </>
  );
}
