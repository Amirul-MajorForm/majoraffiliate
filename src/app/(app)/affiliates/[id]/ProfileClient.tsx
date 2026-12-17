'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { VideoLinksForm } from '@/components/VideoLinksForm';
import { STATUS_LABEL } from '@/lib/format';

export function ProfileActions({ id, handle, jobActive }: { id: string; handle: string; jobActive: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(jobActive);
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [busy, router]);
  useEffect(() => setBusy(jobActive), [jobActive]);
  async function refresh() {
    setMsg(null);
    try {
      const r = await api<{ jobId: string }>(`/api/affiliates/${id}/refresh`, { method: 'POST' });
      setBusy(true);
      for (let i = 0; i < 30; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        const j = await api<{ status: string; error: string | null }>(`/api/jobs/${r.jobId}`);
        if (j.status === 'DONE') { setMsg({ tone: 'good', text: 'Profile refreshed.' }); break; }
        if (j.status === 'FAILED' || j.status === 'SKIPPED') { setMsg({ tone: 'error', text: j.error || 'Refresh failed. The old data is still here.' }); break; }
      }
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    }
    setBusy(false);
    router.refresh();
  }
  return (
    <>
      {msg ? <span className={`pill t-${msg.tone === 'good' ? 'good' : 'bad'}`} role="status" style={{ maxWidth: 360, whiteSpace: 'normal' }}>{msg.text}</span> : null}
      <a className="btn" href={`https://www.tiktok.com/@${handle}`} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />TikTok</a>
      <button className="btn" onClick={refresh} disabled={busy}><Icon name="refresh" size={14} />{busy ? 'Refreshing…' : 'Refresh data'}</button>
    </>
  );
}

export function BlacklistBox({ id, handle, isBlacklisted, askName = false }: { id: string; handle: string; isBlacklisted: boolean; askName?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [by, setBy] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { setBy(localStorage.getItem('mf-name') ?? ''); } catch {} }, []);
  async function submit() {
    setBusy(true); setErr('');
    try {
      if (askName) try { localStorage.setItem('mf-name', by.trim()); } catch {}
      await api(`/api/affiliates/${id}/blacklist`, { body: { action: isBlacklisted ? 'REMOVE' : 'ADD', reason, by: askName ? by.trim() : undefined } });
      setOpen(false); setReason('');
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <section className={`card pad ${isBlacklisted ? 'edge-bad' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 style={{ fontSize: 14 }}>Blacklist</h3>
      <p className="small muted" style={{ margin: 0 }}>{isBlacklisted ? 'This creator is on the global blacklist for every client.' : 'Blacklisting hides a creator from every client and warns anyone who tries to add them to a campaign.'}</p>
      <div><button className={`btn ${isBlacklisted ? '' : 'danger'}`} onClick={() => setOpen(true)}><Icon name="ban" size={14} />{isBlacklisted ? 'Remove from blacklist' : 'Blacklist creator'}</button></div>
      {open ? (
        <Dialog title={isBlacklisted ? `Remove @${handle} from the blacklist?` : `Blacklist @${handle}?`} onClose={() => setOpen(false)}>
          <p className="small" style={{ margin: 0 }}>{isBlacklisted ? 'They will show in the directory again. The history stays.' : 'They will be hidden from the directory for all clients. Your name and the date are recorded with the reason.'}</p>
          <label className="field"><span className="lbl">Reason</span><textarea className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={isBlacklisted ? 'Why is this being lifted?' : 'What happened? Be specific so others understand later.'} /></label>
          {askName ? <label className="field"><span className="lbl">Your name</span><input className="input" value={by} onChange={(e) => setBy(e.target.value)} placeholder="Recorded with the decision" /></label> : null}
          {err ? <div className="notice error" role="alert">{err}</div> : null}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className={`btn ${isBlacklisted ? 'pri' : 'danger-fill'}`} onClick={submit} disabled={busy || reason.trim().length < 3 || (askName && !by.trim())}>{busy ? 'Saving…' : isBlacklisted ? 'Remove from blacklist' : 'Blacklist'}</button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}

const triOpts: [string, string][] = [['', 'Unknown'], ['yes', 'Yes'], ['no', 'No']];
const tri = (v: boolean | null) => (v == null ? '' : v ? 'yes' : 'no');
const untri = (s: string) => (s === '' ? null : s === 'yes');

export function EditProfile(p: { id: string; displayName: string | null; canLivestream: boolean | null; canVideo: boolean | null; notes: string | null; manualFields: string[] }) {
  const router = useRouter();
  const [name, setName] = useState(p.displayName ?? '');
  const [live, setLive] = useState(tri(p.canLivestream));
  const [vid, setVid] = useState(tri(p.canVideo));
  const [notes, setNotes] = useState(p.notes ?? '');
  const [state, setState] = useState<'' | 'saving' | 'saved' | string>('');
  const dirty = name !== (p.displayName ?? '') || live !== tri(p.canLivestream) || vid !== tri(p.canVideo) || notes !== (p.notes ?? '');
  async function save() {
    setState('saving');
    const patch: Record<string, unknown> = {};
    if (name !== (p.displayName ?? '')) patch.displayName = name.trim() || null;
    if (live !== tri(p.canLivestream)) patch.canLivestream = untri(live);
    if (vid !== tri(p.canVideo)) patch.canVideo = untri(vid);
    if (notes !== (p.notes ?? '')) patch.notes = notes || null;
    try {
      await api(`/api/affiliates/${p.id}`, { method: 'PATCH', body: patch });
      setState('saved');
      router.refresh();
    } catch (e) { setState((e as Error).message); }
  }
  return (
    <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h3 style={{ fontSize: 14 }}>Details</h3>
      <label className="field"><span className="lbl">Display name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="From TikTok" /></label>
      <div className="row wrap" style={{ gap: 16 }}>
        <TriField label="Does livestreams" value={live} onChange={setLive} />
        <TriField label="Makes videos" value={vid} onChange={setVid} />
      </div>
      <label className="field"><span className="lbl">Notes</span><textarea className="textarea" rows={8} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Rates, how they like to be contacted, what worked before…" /></label>
      <span className="help">Fields you edit here are kept when a workbook is imported again{p.manualFields.length ? ` (kept so far: ${p.manualFields.join(', ')})` : ''}.</span>
      <div className="row">
        <button className="btn pri" onClick={save} disabled={!dirty || state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save changes'}</button>
        {state === 'saved' && !dirty ? <span className="small" style={{ color: 'var(--good)' }}>Saved</span> : null}
        {state && !['saving', 'saved'].includes(state) ? <span className="small" style={{ color: 'var(--bad)' }}>{state}</span> : null}
      </div>
    </section>
  );
}

function TriField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <span className="lbl">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {triOpts.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
      </div>
    </div>
  );
}

export function AddWork({ affiliateId, handle, isBlacklisted, blacklistReason, campaigns }: { affiliateId: string; handle: string; isBlacklisted: boolean; blacklistReason: string | null; campaigns: { id: string; label: string }[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<'' | 'campaign' | 'videos'>('');
  const [camp, setCamp] = useState('');
  const [status, setStatus] = useState('SHORTLISTED');
  const [override, setOverride] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function addCampaign() {
    setBusy(true); setErr('');
    try {
      await api('/api/engagements', { body: { campaignId: camp, affiliateId, status, overrideReason: override.trim() || undefined } });
      setMode(''); setCamp(''); setOverride('');
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row wrap">
        <h3 style={{ fontSize: 14 }} className="grow">Client work</h3>
        <button className="btn" onClick={() => setMode(mode === 'campaign' ? '' : 'campaign')} aria-expanded={mode === 'campaign'}><Icon name="plus" size={14} />Add to campaign</button>
        <button className="btn" onClick={() => setMode(mode === 'videos' ? '' : 'videos')} aria-expanded={mode === 'videos'}><Icon name="link" size={14} />Add video links</button>
      </div>
      {mode === 'campaign' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <div className="row wrap">
            <select className="select grow" value={camp} onChange={(e) => setCamp(e.target.value)} aria-label="Campaign">
              <option value="">Choose a campaign</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {isBlacklisted ? (
            <div className="notice error" style={{ flexDirection: 'column' }}>
              <strong>@{handle} is blacklisted: {blacklistReason}</strong>
              <input className="input" style={{ width: '100%' }} placeholder="Reason for adding them anyway (recorded)" value={override} onChange={(e) => setOverride(e.target.value)} />
            </div>
          ) : null}
          {err ? <div className="notice error" role="alert">{err}</div> : null}
          <div><button className="btn pri" onClick={addCampaign} disabled={busy || !camp || (isBlacklisted && override.trim().length < 3)}>{busy ? 'Adding…' : 'Add to campaign'}</button></div>
        </div>
      ) : null}
      {mode === 'videos' ? (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <VideoLinksForm affiliateId={affiliateId} campaigns={campaigns} blacklisted={isBlacklisted ? { handle, reason: blacklistReason } : null} compactMode />
        </div>
      ) : null}
    </section>
  );
}

export function EngagementRowActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [v, setV] = useState(status);
  const [err, setErr] = useState('');
  async function change(s: string) {
    setV(s); setErr('');
    try {
      await api(`/api/engagements/${id}`, { method: 'PATCH', body: { status: s } });
      router.refresh();
    } catch (e) { setErr((e as Error).message); setV(status); }
  }
  return (
    <span className="row">
      <select className="select" style={{ height: 28, fontSize: 12 }} value={v} onChange={(e) => change(e.target.value)} aria-label="Change status">
        {Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {err ? <span className="xs" style={{ color: 'var(--bad)' }}>{err}</span> : null}
    </span>
  );
}

type Contact = { id: string; realName: string | null; whatsapp: string | null; address: string | null; createdAt: string };

export function ContactsPanel({ id, count, locked = false }: { id: string; count: number; locked?: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Contact[] | null>(null);
  const [err, setErr] = useState('');
  async function show() {
    try { setRows((await api<{ contacts: Contact[] }>(`/api/affiliates/${id}/contacts`)).contacts); } catch (e) { setErr((e as Error).message); }
  }
  async function del() {
    if (!confirm('Delete all personal details for this creator? This cannot be undone.')) return;
    try { await api(`/api/affiliates/${id}/contacts`, { method: 'DELETE' }); setRows([]); router.refresh(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <section className="card pad edge-warn" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="row"><Icon name="lock" size={14} /><h3 style={{ fontSize: 14 }}>Personal details</h3><span className="pill t-warn">Admins only</span></div>
      <p className="small muted" style={{ margin: 0 }}>{count ? `${count} record${count === 1 ? '' : 's'} from recruitment forms.${locked ? '' : ' Every view is logged.'}` : 'None stored for this creator.'}</p>
      {locked && count ? <div className="notice warn">Hidden while the app is open to anyone. Turn login back on (REQUIRE_LOGIN=true) and sign in as an admin to see them.</div> : null}
      {err ? <div className="notice error">{err}</div> : null}
      {count && !rows && !locked ? <div><button className="btn" onClick={show}>Show details</button></div> : null}
      {rows?.map((c) => (
        <div key={c.id} className="tile small" style={{ display: 'grid', gap: 3 }}>
          <div><span className="lbl">Name </span>{c.realName || '\u2014'}</div>
          <div><span className="lbl">WhatsApp </span>{c.whatsapp || '\u2014'}</div>
          <div><span className="lbl">Address </span>{c.address || '\u2014'}</div>
        </div>
      ))}
      {count && !locked ? <div><button className="btn danger sm" onClick={del}>Delete personal details</button></div> : null}
    </section>
  );
}
