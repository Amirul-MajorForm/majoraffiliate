'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from './client-fetch';
import { Icon } from './Icon';

type Check = { input: string; outcome: 'add' | 'duplicate_in_paste' | 'already_tracked' | 'other_author' | 'invalid' | 'unresolved'; videoId: string | null; message: string; authorHandle: string | null };

const TONE: Record<Check['outcome'], [string, string]> = {
  add: ['good', 'Will add'],
  unresolved: ['info', 'Will add, check later'],
  duplicate_in_paste: ['neutral', 'Repeat'],
  already_tracked: ['neutral', 'Already tracked'],
  other_author: ['warn', 'Other creator'],
  invalid: ['bad', 'Not a video link'],
};

/**
 * Paste one or many TikTok video links (full or short, one per line or several in one cell).
 * Step 1 checks them, step 2 saves the ones that pass.
 */
export function VideoLinksForm({ affiliateId, campaignId, campaigns, blacklisted: blProp, compactMode = false, onSaved }: {
  affiliateId?: string | null;
  campaignId?: string | null;
  campaigns?: { id: string; label: string }[];
  blacklisted?: { handle: string; reason: string | null } | null;
  compactMode?: boolean;
  onSaved?: (n: number) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [camp, setCamp] = useState(campaignId ?? '');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [includeOther, setIncludeOther] = useState(false);
  const [override, setOverride] = useState('');
  const [bl409, setBl409] = useState<{ handle: string; reason: string | null } | null>(null);
  const blacklisted = blProp ?? bl409;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  async function check() {
    setErr(''); setDone(''); setBusy(true);
    try {
      const r = await api<{ checks: Check[] }>('/api/videos/check', { body: { text, affiliateId } });
      setChecks(r.checks);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function save() {
    setErr(''); setBusy(true);
    try {
      const r = await api<{ saved: number }>('/api/videos', { body: { text, affiliateId, campaignId: camp || null, includeOtherAuthor: includeOther, overrideReason: override.trim() || undefined } });
      setDone(r.saved ? `Saved ${r.saved} video${r.saved === 1 ? '' : 's'}. Covers and stats load in the background.` : 'Nothing new to save.');
      setText(''); setChecks(null); setOverride(''); setBl409(null);
      onSaved?.(r.saved);
      router.refresh();
    } catch (e) {
      const ex = e as Error & { status?: number; data?: { handle?: string } };
      if (ex.status === 409) setBl409({ handle: ex.data?.handle ?? 'This creator', reason: ex.message.replace(/^@\S+ is blacklisted: /, '') });
      else setErr(ex.message);
    }
    setBusy(false);
  }
  const count = checks?.filter((c) => c.outcome === 'add' || c.outcome === 'unresolved' || (c.outcome === 'other_author' && includeOther)).length ?? 0;
  const hasOther = checks?.some((c) => c.outcome === 'other_author');
  const showOverride = !!blacklisted && !!camp;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {campaigns && !campaignId ? (
        <label className="field">
          <span className="lbl">Campaign</span>
          <select className="select" value={camp} onChange={(e) => setCamp(e.target.value)}>
            <option value="">No campaign (just track the video)</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      ) : null}
      <label className="field">
        <span className="lbl">Video links</span>
        <textarea className="textarea" rows={compactMode ? 3 : 5} value={text} onChange={(e) => { setText(e.target.value); setChecks(null); }} placeholder={'https://www.tiktok.com/@creator/video/7412345678901234567\nhttps://vt.tiktok.com/ZSabc123/'} />
        <span className="help">Full or short links. One per line, or several pasted together. Repeats are skipped.</span>
      </label>
      {checks ? (
        <div className="card table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
          <table className="t">
            <thead><tr><th>Link</th><th>Result</th><th>Note</th></tr></thead>
            <tbody>
              {checks.map((c, i) => (
                <tr key={i}>
                  <td className="ellipsis" style={{ maxWidth: 260 }} title={c.input}>{c.input}</td>
                  <td><span className={`pill t-${TONE[c.outcome][0]}`}>{TONE[c.outcome][1]}</span></td>
                  <td className="wrapcell">{c.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {hasOther ? (
        <label className="row small"><input type="checkbox" checked={includeOther} onChange={(e) => setIncludeOther(e.target.checked)} /> Save videos by other creators too</label>
      ) : null}
      {showOverride && checks ? (
        <div className="notice error" style={{ flexDirection: 'column' }}>
          <div className="row"><Icon name="ban" size={14} /><strong>{blacklisted.handle.startsWith('This') ? blacklisted.handle : `@${blacklisted.handle}`} is blacklisted.</strong></div>
          <div>{blacklisted.reason}</div>
          <input className="input" style={{ width: '100%' }} placeholder="Reason for adding them to this campaign anyway" value={override} onChange={(e) => setOverride(e.target.value)} />
        </div>
      ) : null}
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      {done ? <div className="notice good" role="status">{done}</div> : null}
      <div className="row">
        {!checks ? (
          <button className="btn" onClick={check} disabled={busy || !text.trim()}>{busy ? 'Checking…' : 'Check links'}</button>
        ) : (
          <>
            <button className="btn pri" onClick={save} disabled={busy || !count || (!!showOverride && override.trim().length < 3)}>{busy ? 'Saving…' : `Save ${count} video${count === 1 ? '' : 's'}`}</button>
            <button className="btn" onClick={() => setChecks(null)} disabled={busy}>Edit links</button>
          </>
        )}
      </div>
    </div>
  );
}
