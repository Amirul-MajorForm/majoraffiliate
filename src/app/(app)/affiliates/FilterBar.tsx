'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { filtersToQuery, type Filters } from '@/lib/directory';
import { STATUS_LABEL, APPROVAL_LABEL } from '@/lib/format';
import { Icon } from '@/components/Icon';

type Opt = { id: string; name: string; clientId?: string };

export function FilterBar({ filters, clients, campaigns, products }: { filters: Filters; clients: Opt[]; campaigns: Opt[]; products: Opt[] }) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(filters.q);
  const [more, setMore] = useState(Boolean(filters.fmin || filters.fmax || filters.emin || filters.emax || filters.product || filters.approval || filters.data));
  useEffect(() => setQ(filters.q), [filters.q]);

  function go(patch: Partial<Filters>) {
    const next = { ...filters, ...patch, take: 48 };
    if ('client' in patch) { next.campaign = ''; next.product = ''; }
    const s = filtersToQuery(next);
    start(() => router.replace(`${path}${s ? `?${s}` : ''}`, { scroll: false }));
  }
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => go({ q }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const camps = campaigns.filter((c) => !filters.client || c.clientId === filters.client);
  const prods = products.filter((c) => !filters.client || c.clientId === filters.client);
  const active = [filters.q, filters.client, filters.campaign, filters.product, filters.progress, filters.approval, filters.cap, filters.fmin, filters.fmax, filters.emin, filters.emax, filters.bl, filters.data].filter((v) => v !== '' && v != null).length;
  const num = (v: number | null) => (v == null ? '' : String(v));

  return (
    <div className="card pad filters" style={{ display: "flex", flexDirection: "column", gap: 10, opacity: pending ? 0.75 : 1, transition: 'opacity .12s' }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <label className="search grow" style={{ minWidth: 200, maxWidth: 340 }}>
          <Icon name="search" size={14} />
          <span className="sr-only">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search handle or name" type="search" />
        </label>
        <select className="select" aria-label="Client" value={filters.client} onChange={(e) => go({ client: e.target.value })}>
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="select" aria-label="Campaign" value={filters.campaign} onChange={(e) => go({ campaign: e.target.value })} style={{ maxWidth: 240 }}>
          <option value="">All campaigns</option>
          {camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="select" aria-label="Progress" value={filters.progress} onChange={(e) => go({ progress: e.target.value as Filters['progress'] })}>
          <option value="">Any progress</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="select" aria-label="Sort" value={`${filters.sort}:${filters.dir}`} onChange={(e) => { const [sort, dir] = e.target.value.split(':'); go({ sort: sort as Filters['sort'], dir: dir as Filters['dir'] }); }}>
          <option value="followers:desc">Most followers</option>
          <option value="followers:asc">Fewest followers</option>
          <option value="engagement:desc">Highest engagement</option>
          <option value="engagement:asc">Lowest engagement</option>
          <option value="fee:asc">Lowest talent fee</option>
          <option value="fee:desc">Highest talent fee</option>
          <option value="gmv:desc">Highest GMV</option>
          <option value="gmv:asc">Lowest GMV</option>
          <option value="recent:desc">Most recent activity</option>
          <option value="name:asc">Name A to Z</option>
          <option value="name:desc">Name Z to A</option>
        </select>
        <button className="btn" type="button" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="filter" size={14} />More filters</button>
        {active ? <button className="btn" type="button" onClick={() => { setQ(''); start(() => router.replace(`${path}${filters.view === 'list' ? '?view=list' : ''}`, { scroll: false })); }}>Clear ({active})</button> : null}
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="lbl" style={{ marginRight: 2 }}>Capability</span>
        {([['', 'Any'], ['live', 'Livestream'], ['video', 'Videos'], ['both', 'Both']] as const).map(([k, l]) => (
          <button key={k} type="button" className="chip" aria-pressed={filters.cap === k} onClick={() => go({ cap: k })}>{l}</button>
        ))}
        <span style={{ width: 10 }} />
        <button type="button" className="chip bad" aria-pressed={filters.bl === 'include'} onClick={() => go({ bl: filters.bl === 'include' ? '' : 'include' })}><Icon name="ban" size={12} />Show blacklisted</button>
        <button type="button" className="chip bad" aria-pressed={filters.bl === 'only'} onClick={() => go({ bl: filters.bl === 'only' ? '' : 'only' })}>Blacklisted only</button>
      </div>
      {more ? (
        <div className="row wrap" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <select className="select" aria-label="Product" value={filters.product} onChange={(e) => go({ product: e.target.value })} style={{ maxWidth: 220 }}>
            <option value="">Any product</option>
            {prods.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="select" aria-label="Approval" value={filters.approval} onChange={(e) => go({ approval: e.target.value as Filters['approval'] })}>
            <option value="">Any approval</option>
            {Object.entries(APPROVAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <RangeInput label="Followers" min={num(filters.fmin)} max={num(filters.fmax)} placeholder={['10k', '500k']} onChange={(a, b) => go({ fmin: parse(a), fmax: parse(b) })} />
          <RangeInput label="Eng. rate %" min={num(filters.emin)} max={num(filters.emax)} placeholder={['2', '15']} onChange={(a, b) => go({ emin: parse(a), emax: parse(b) })} />
          <select className="select" aria-label="Data" value={filters.data} onChange={(e) => go({ data: e.target.value as Filters['data'] })}>
            <option value="">Any data state</option>
            <option value="stale">Needs refresh or failed</option>
            <option value="novideos">No tracked videos</option>
          </select>
        </div>
      ) : null}
    </div>
  );
}

function parse(s: string): number | null {
  const m = s.trim().toLowerCase().match(/^([\d.]+)\s*([km]?)$/);
  if (!m) return null;
  return parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1);
}

function RangeInput({ label, min, max, placeholder, onChange }: { label: string; min: string; max: string; placeholder: [string, string]; onChange: (a: string, b: string) => void }) {
  const [a, setA] = useState(min);
  const [b, setB] = useState(max);
  useEffect(() => { setA(min); setB(max); }, [min, max]);
  const commit = () => { if (a !== min || b !== max) onChange(a, b); };
  return (
    <span className="row" style={{ gap: 4 }}>
      <span className="lbl">{label}</span>
      <input className="input" style={{ width: 70 }} aria-label={`${label} from`} placeholder={placeholder[0]} value={a} onChange={(e) => setA(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      <span className="muted">to</span>
      <input className="input" style={{ width: 70 }} aria-label={`${label} to`} placeholder={placeholder[1]} value={b} onChange={(e) => setB(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </span>
  );
}
