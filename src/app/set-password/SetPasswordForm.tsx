'use client';
import { useState } from 'react';

export function SetPasswordForm({ token }: { token: string }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pw = String(f.get('password'));
    if (pw !== String(f.get('confirm'))) return setErr('The two passwords do not match.');
    setErr('');
    setBusy(true);
    const res = await fetch('/api/auth/set-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, password: pw }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(data.error || 'Could not save the password.');
      setBusy(false);
      return;
    }
    window.location.href = '/login?done=1';
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      <label className="field"><span className="lbl">New password</span><input className="input" name="password" type="password" autoComplete="new-password" minLength={10} required autoFocus /></label>
      <label className="field"><span className="lbl">Type it again</span><input className="input" name="confirm" type="password" autoComplete="new-password" minLength={10} required /></label>
      <button className="btn pri" type="submit" disabled={busy} style={{ height: 36 }}>{busy ? 'Saving…' : 'Save password'}</button>
    </form>
  );
}
