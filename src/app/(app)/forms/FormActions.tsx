'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';

export function CopyFormLink({ token, small = false }: { token: string; small?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    const url = `${window.location.origin}/f/${token}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { prompt('Copy this link:', url); }
  }
  return <button type="button" className={`btn${small ? ' sm' : ' pri'}`} onClick={copy}><Icon name={copied ? 'check' : 'link'} size={small ? 12 : 14} />{copied ? 'Copied' : 'Copy link'}</button>;
}

export function FormStatus({ id, open, responses }: { id: string; open: boolean; responses: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>, after: () => void) {
    setBusy(true);
    try { await fn(); after(); } catch (e) { alert((e as Error).message); }
    setBusy(false);
  }
  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={() => run(() => api(`/api/forms/${id}`, { method: 'PATCH', body: { open: !open } }), () => router.refresh())}>{open ? 'Stop taking answers' : 'Take answers again'}</button>
      {!responses ? <button type="button" className="btn danger" disabled={busy} onClick={() => confirm('Delete this form? Its link will stop working.') && run(() => api(`/api/forms/${id}`, { method: 'DELETE' }), () => { router.push('/forms'); router.refresh(); })}>Delete</button> : null}
    </>
  );
}

export function Approval({ responseId, value }: { responseId: string; value: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function change(approval: string) {
    setBusy(true);
    try { await api(`/api/forms/responses/${responseId}`, { method: 'PATCH', body: { approval } }); router.refresh(); } catch (e) { alert((e as Error).message); }
    setBusy(false);
  }
  return (
    <select className="select" aria-label="Decision" value={value ?? 'PENDING'} disabled={busy} onChange={(e) => change(e.target.value)}>
      <option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="NOT_APPROVED">Not approved</option>
    </select>
  );
}
