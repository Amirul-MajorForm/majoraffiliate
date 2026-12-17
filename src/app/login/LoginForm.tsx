'use client';
import { useState } from 'react';

export function LoginForm({ next, done }: { next: string; done: boolean }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: f.get('email'), password: f.get('password') }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(data.error || 'Could not sign in.');
      setBusy(false);
      return;
    }
    window.location.href = next;
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {done ? <div className="notice good" role="status">Password saved. Sign in with it now.</div> : null}
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      <label className="field"><span className="lbl">Email</span><input className="input" name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label className="field"><span className="lbl">Password</span><input className="input" name="password" type="password" autoComplete="current-password" required /></label>
      <button className="btn pri" type="submit" disabled={busy} style={{ height: 36 }}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
