'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from './client-fetch';
import { Dialog } from './Dialog';

/** Add or lift a blacklist entry, with a reason (and the person's name while login is off). */
export function BlacklistDialog({ id, handle, isBlacklisted, askName, onClose }: { id: string; handle: string; isBlacklisted: boolean; askName: boolean; onClose: () => void }) {
  const router = useRouter();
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
      onClose();
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <Dialog title={isBlacklisted ? `Remove @${handle} from the blacklist?` : `Blacklist @${handle}?`} onClose={onClose}>
      <p className="small" style={{ margin: 0 }}>{isBlacklisted ? 'They will show in the directory again. The history stays.' : 'They will be hidden from the directory for all clients. Your name and the date are recorded with the reason.'}</p>
      <label className="field"><span className="lbl">Reason</span><textarea className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={isBlacklisted ? 'Why is this being lifted?' : 'What happened? Be specific so others understand later.'} /></label>
      {askName ? <label className="field"><span className="lbl">Your name</span><input className="input" value={by} onChange={(e) => setBy(e.target.value)} placeholder="Recorded with the decision" /></label> : null}
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className={`btn ${isBlacklisted ? 'pri' : 'danger-fill'}`} onClick={submit} disabled={busy || reason.trim().length < 3 || (askName && !by.trim())}>{busy ? 'Saving…' : isBlacklisted ? 'Remove from blacklist' : 'Blacklist'}</button>
      </div>
    </Dialog>
  );
}
