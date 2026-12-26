'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar } from './Avatar';
import { Blocks } from './mask';
import { canDecide, clientStage, isWaiting, type PortalTalent } from '@/lib/client-review';
import { compact, pct, STATUS_LABEL } from '@/lib/format';

const STAGES = [['WAITING', 'Waiting for approval'], ['ARRANGE_DELIVERY', STATUS_LABEL.ARRANGE_DELIVERY], ['PENDING_CONTENT', STATUS_LABEL.PENDING_CONTENT], ['CONTENT_POSTED', STATUS_LABEL.CONTENT_POSTED]];

/** The client's creators: approve new ones, then follow each through delivery and content. */
export function PortalTalentList({ items, token, showCampaign, masked }: { items: PortalTalent[]; token: string; showCampaign: boolean; masked: boolean }) {
  const [stage, setStage] = useState('');
  const count = (k: string) => items.filter((t) => clientStage(t).key === k).length;
  const waiting = items.filter(isWaiting);
  const rest = items.filter((t) => !isWaiting(t));
  const shown = stage === 'WAITING' ? [] : stage ? rest.filter((t) => clientStage(t).key === stage) : rest;
  return (
    <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ fontSize: 16 }}>Creators ({items.length})</h2>
      <div className="tiles">
        {STAGES.map(([k, l]) => <button type="button" key={k} className="tile" aria-pressed={stage === k} onClick={() => setStage(stage === k ? '' : k)}><div className="lbl">{l}</div><div className="kpi">{count(k)}</div></button>)}
      </div>
      {waiting.length && (!stage || stage === 'WAITING') ? (
        <div className="pt-list">{waiting.map((t) => <Row key={t.id} t={t} token={token} showCampaign={showCampaign} masked={masked} />)}</div>
      ) : null}
      {shown.length ? <div className="pt-list">{shown.map((t) => <Row key={t.id} t={t} token={token} showCampaign={showCampaign} masked={masked} />)}</div> : null}
      {stage && !(stage === 'WAITING' ? waiting.length : shown.length) ? <div className="empty" style={{ padding: 14 }}>No creators at this stage.</div> : null}
    </section>
  );
}

function Row({ t, token, showCampaign, masked }: { t: PortalTalent; token: string; showCampaign: boolean; masked: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [declining, setDeclining] = useState(false);
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState('');
  const stage = clientStage(t);
  const makes = [t.canLivestream ? 'Livestreams' : '', t.canVideo ? 'Short videos' : ''].filter(Boolean).join(', ');
  const open = canDecide(t.status, t.decision);

  async function decide(decision: 'APPROVED' | 'NOT_APPROVED') {
    setBusy(true); setErr('');
    try {
      const res = await fetch(`/api/c/${encodeURIComponent(token)}/decisions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: t.id, decision, note: decision === 'NOT_APPROVED' ? note : null }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not save. Try again.');
      setDeclining(false); setChanging(false); setNote('');
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="pt-row">
      <Avatar src={masked ? null : t.avatar} name={null} handle={t.handle} size={40} />
      <div className="pt-who">
        {masked ? <strong><Blocks text={`@${t.handle}`} /></strong> : <a href={t.profileUrl} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>@{t.handle}</a>}
        <div className="small muted">{[t.followers == null ? '' : `${compact(t.followers)} followers`, t.engagementRate == null ? '' : `${pct(t.engagementRate)} engagement`, makes].filter(Boolean).join(' · ')}</div>
        {showCampaign ? <div className="xs muted"><Blocks text={t.campaign} /></div> : null}
        {t.note ? <div className="xs muted">Your note: <Blocks text={t.note} /></div> : null}
      </div>
      <div className="pt-act">
        {t.videos ? <span className="small muted">{t.videos} video{t.videos === 1 ? '' : 's'}</span> : null}
        {isWaiting(t) || changing ? (declining ? null : (
          <>
            <button className="btn sm pri" disabled={busy} onClick={() => decide('APPROVED')}>Approve</button>
            <button className="btn sm" disabled={busy} onClick={() => setDeclining(true)}>Decline</button>
            {changing ? <button className="btn sm" disabled={busy} onClick={() => setChanging(false)}>Cancel</button> : null}
          </>
        )) : (
          <>
            <span className={`pill t-${stage.tone}`}>{stage.label}</span>
            {open ? <button className="btn sm" onClick={() => setChanging(true)}>Change</button> : null}
          </>
        )}
      </div>
      {declining ? (
        <div className="pt-note">
          <input className="input grow" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Reason (optional)" aria-label="Reason" />
          <button className="btn sm danger" disabled={busy} onClick={() => decide('NOT_APPROVED')}>Decline creator</button>
          <button className="btn sm" disabled={busy} onClick={() => setDeclining(false)}>Cancel</button>
        </div>
      ) : null}
      {err ? <div className="notice error small pt-note" role="alert">{err}</div> : null}
    </div>
  );
}
