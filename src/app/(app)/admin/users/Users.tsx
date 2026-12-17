'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { ago } from '@/lib/format';

type U = { id: string; name: string; email: string; role: 'ADMIN' | 'MEMBER'; active: boolean; hasPassword: boolean; lastSeen: string | null };

export function Users({ users, meId }: { users: U[]; meId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'MEMBER' });
  const [link, setLink] = useState<{ who: string; url: string; kind: string } | null>(null);
  const [err, setErr] = useState('');
  async function invite() {
    setErr('');
    try {
      const r = await api<{ inviteUrl: string }>('/api/users', { body: form });
      setOpen(false);
      setLink({ who: form.email, url: r.inviteUrl, kind: 'Invite' });
      setForm({ name: '', email: '', role: 'MEMBER' });
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
  }
  async function patch(id: string, body: Record<string, unknown>) {
    setErr('');
    try { await api(`/api/users/${id}`, { method: 'PATCH', body }); router.refresh(); } catch (e) { setErr((e as Error).message); }
  }
  async function reset(u: U) {
    setErr('');
    try { const r = await api<{ url: string }>(`/api/users/${u.id}/reset`, { method: 'POST' }); setLink({ who: u.email, url: r.url, kind: 'Password reset' }); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <>
      <div className="row"><div className="grow" /><button className="btn pri" onClick={() => setOpen(true)}><Icon name="plus" size={14} />Invite someone</button></div>
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      {link ? (
        <div className="notice info" style={{ flexDirection: 'column' }} role="status">
          <strong>{link.kind} link for {link.who}</strong>
          <span>Send this link to them directly. It works once and expires in {link.kind === 'Invite' ? '3 days' : '24 hours'}. This app does not send email.</span>
          <div className="row" style={{ width: '100%' }}>
            <input className="input grow" readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Link" />
            <button className="btn" onClick={() => navigator.clipboard.writeText(link.url)}>Copy</button>
            <button className="btn" onClick={() => setLink(null)}>Done</button>
          </div>
        </div>
      ) : null}
      <section className="card table-wrap">
        <table className="t">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last seen</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.active ? undefined : 'inactive'}>
                <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{u.name}{u.id === meId ? <span className="muted" style={{ fontWeight: 400 }}> (you)</span> : null}</td>
                <td>{u.email}</td>
                <td>
                  <select className="select" style={{ height: 28, fontSize: 12 }} value={u.role} disabled={u.id === meId} onChange={(e) => patch(u.id, { role: e.target.value })} aria-label={`Role for ${u.name}`}>
                    <option value="MEMBER">Member</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </td>
                <td>{!u.active ? <span className="pill t-neutral">Removed</span> : u.hasPassword ? <span className="pill t-good">Active</span> : <span className="pill t-warn">Invite not used</span>}</td>
                <td>{u.lastSeen ? ago(u.lastSeen) : 'never'}</td>
                <td>
                  <span className="row">
                    {u.active ? <button className="btn sm" onClick={() => reset(u)}>{u.hasPassword ? 'Reset link' : 'New invite link'}</button> : null}
                    {u.id !== meId ? (u.active ? <button className="btn sm danger" onClick={() => confirm(`Remove ${u.name}'s access? They are signed out at once.`) && patch(u.id, { active: false })}>Remove</button> : <button className="btn sm" onClick={() => patch(u.id, { active: true })}>Restore</button>) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {open ? (
        <Dialog title="Invite someone" onClose={() => setOpen(false)} width={440}>
          <label className="field"><span className="lbl">Name</span><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="field"><span className="lbl">Work email</span><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <div className="field"><span className="lbl">Role</span>
            <div className="seg" role="group" aria-label="Role">
              <button type="button" aria-pressed={form.role === 'MEMBER'} onClick={() => setForm({ ...form, role: 'MEMBER' })}>Member</button>
              <button type="button" aria-pressed={form.role === 'ADMIN'} onClick={() => setForm({ ...form, role: 'ADMIN' })}>Admin</button>
            </div>
          </div>
          {err ? <div className="notice error">{err}</div> : null}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn pri" onClick={invite} disabled={!form.name.trim() || !form.email.includes('@')}>Create invite link</button></div>
        </Dialog>
      ) : null}
    </>
  );
}
