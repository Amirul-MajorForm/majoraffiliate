'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';
import { BlacklistDialog } from '@/components/BlacklistDialog';
import { money, parseMoney } from '@/lib/format';
import { TILE_DRAG_TYPE } from '@/components/drag';

type Cap = '' | 'live' | 'video' | 'both';
const toCap = (live: boolean | null, video: boolean | null): Cap => (live && video ? 'both' : live ? 'live' : video ? 'video' : '');
const fromCap: Record<Cap, { canLivestream: boolean | null; canVideo: boolean | null }> = {
  '': { canLivestream: null, canVideo: null },
  live: { canLivestream: true, canVideo: false },
  video: { canLivestream: false, canVideo: true },
  both: { canLivestream: true, canVideo: true },
};

/** Capability picker for a directory tile. Saves straight away. */
export function CapabilitySelect({ id, handle, live, video }: { id: string; handle: string; live: boolean | null; video: boolean | null }) {
  const router = useRouter();
  const [value, setValue] = useState<Cap>(toCap(live, video));
  const [state, setState] = useState<'' | 'saving' | 'error'>('');
  async function change(next: Cap) {
    const prev = value;
    setValue(next);
    setState('saving');
    try {
      await api(`/api/affiliates/${id}`, { method: 'PATCH', body: fromCap[next] });
      setState('');
      router.refresh();
    } catch {
      setValue(prev);
      setState('error');
    }
  }
  return (
    <span className="tile-ctl row grow" style={{ gap: 6, minWidth: 0 }}>
      <select
        className={`select cap-select${value ? '' : ' unknown'}`}
        aria-label={`Capability of @${handle}`}
        value={value}
        disabled={state === 'saving'}
        onChange={(e) => change(e.target.value as Cap)}
      >
        <option value="">Capability unknown</option>
        <option value="live">Livestream</option>
        <option value="video">Short video</option>
        <option value="both">Live + video</option>
      </select>
      {state === 'error' ? <span className="small" style={{ color: 'var(--bad)' }} role="alert">Not saved</span> : null}
    </span>
  );
}

/** Talent fee or GMV in the list: type an amount, then press Enter or click away to save. */
export function MoneyCell({ id, field, label, value }: { id: string; field: 'talentFee' | 'gmv'; label: string; value: number | null }) {
  const router = useRouter();
  const start = value == null ? '' : money(value);
  const [text, setText] = useState(start);
  const [state, setState] = useState<'' | 'saving' | 'bad' | 'error'>('');
  async function commit() {
    const n = parseMoney(text);
    if (n === undefined) return setState('bad');
    if (n === value) { setText(start); return setState(''); }
    setState('saving');
    try {
      await api(`/api/affiliates/${id}`, { method: 'PATCH', body: { [field]: n } });
      setText(n == null ? '' : money(n));
      setState('');
      router.refresh();
    } catch { setState('error'); }
  }
  return (
    <span style={{ display: 'inline-block' }}>
      <input
        className="input money-input"
        inputMode="text"
        aria-label={label}
        aria-invalid={state === 'bad'}
        placeholder="Add"
        value={text}
        disabled={state === 'saving'}
        onChange={(e) => { setText(e.target.value); setState(''); }}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(start); setState(''); } }}
      />
      {state === 'bad' || state === 'error' ? <span className="xs" style={{ display: 'block', color: 'var(--bad)' }} role="alert">{state === 'bad' ? 'Not an amount' : 'Not saved'}</span> : null}
    </span>
  );
}

/** Blacklist (or lift it) from a directory tile, with the same reason dialog as the profile. */
export function TileBlacklist({ id, handle, isBlacklisted, askName }: { id: string; handle: string; isBlacklisted: boolean; askName: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`btn sm icon-btn tile-ctl ${isBlacklisted ? '' : 'danger'}`}
        onClick={() => setOpen(true)}
        title={isBlacklisted ? `Remove @${handle} from the blacklist` : `Blacklist @${handle}`}
        aria-label={isBlacklisted ? `Remove @${handle} from the blacklist` : `Blacklist @${handle}`}
      >
        <Icon name="ban" size={13} />
      </button>
      {open ? <BlacklistDialog id={id} handle={handle} isBlacklisted={isBlacklisted} askName={askName} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** A directory tile that can be dragged onto Preferred in the sidebar. */
export function DragTile({ id, handle, className, children }: { id: string; handle: string; className: string; children: React.ReactNode }) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={`${className}${dragging ? ' dragging' : ''}`}
      draggable
      onDragStart={(e) => {
        // Let text selection and form controls inside the tile behave normally.
        if ((e.target as HTMLElement).closest('select, button, input')) return e.preventDefault();
        e.dataTransfer.setData(TILE_DRAG_TYPE, JSON.stringify({ id, handle }));
        e.dataTransfer.setData('text/plain', `@${handle}`);
        e.dataTransfer.effectAllowed = 'copy';
        setDragging(true);
        document.body.classList.add('tile-dragging');
      }}
      onDragEnd={() => {
        setDragging(false);
        document.body.classList.remove('tile-dragging');
      }}
    >
      {children}
    </div>
  );
}

/** Star on a tile: add to or remove from Preferred. */
export function TilePreferred({ id, handle, preferred }: { id: string; handle: string; preferred: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(preferred);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(preferred), [preferred]);
  async function toggle() {
    const next = !on;
    setOn(next);
    setBusy(true);
    try {
      await api(`/api/affiliates/${id}`, { method: 'PATCH', body: { preferred: next } });
      router.refresh();
    } catch {
      setOn(!next);
    } finally {
      setBusy(false);
    }
  }
  const label = on ? `Remove @${handle} from Preferred` : `Add @${handle} to Preferred`;
  return (
    <button type="button" className={`btn sm icon-btn tile-ctl pref-btn${on ? ' on' : ''}`} onClick={toggle} disabled={busy} title={label} aria-label={label} aria-pressed={on}>
      <Icon name="star" size={13} />
    </button>
  );
}
