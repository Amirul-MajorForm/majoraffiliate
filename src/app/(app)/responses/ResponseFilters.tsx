'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { STATUS_LABEL } from '@/lib/format';

type Opt = { id: string; name: string };
export type RF = { q: string; client: string; form: string; answer: string; progress: string };

export function ResponseFilters({ f, clients, forms }: { f: RF; clients: Opt[]; forms: Opt[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(f.q);
  function go(patch: Partial<RF>) {
    const p = new URLSearchParams(Object.entries({ ...f, q, ...patch }).filter(([, v]) => v));
    start(() => router.replace(`/responses${p.size ? `?${p}` : ''}`, { scroll: false }));
  }
  const pick = (k: keyof RF, label: string, opts: [string, string][]) => (
    <select className="select" aria-label={label} value={f[k]} onChange={(e) => go({ [k]: e.target.value })}>
      <option value="">{label}</option>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  return (
    <form className="row wrap" style={{ gap: 8, opacity: pending ? 0.75 : 1 }} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      <input className="input" style={{ maxWidth: 220 }} type="search" placeholder="Search handle" aria-label="Search handle" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) go({ q: '' }); }} />
      {pick('client', 'All clients', clients.map((c) => [c.id, c.name]))}
      {pick('form', 'All forms', forms.map((c) => [c.id, c.name]))}
      {pick('answer', 'Any client answer', [['unsent', 'Not sent'], ['waiting', 'Sent, waiting'], ['yes', 'Client approved'], ['no', 'Client declined']])}
      {pick('progress', 'Any progress', Object.entries(STATUS_LABEL))}
    </form>
  );
}
