'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Avatar } from '@/components/Avatar';
import { avatarSrc } from '@/lib/avatar-src';
import { Icon } from '@/components/Icon';
import { compact, pct } from '@/lib/format';
import { ScreenshotReader } from './ScreenshotReader';

type Mini = { id: string; handle: string; displayName: string | null; avatarUrl: string | null; followers: number | null; isBlacklisted: boolean; blacklistReason: string | null };
type Resolved =
  | { ok: true; handle: string; status: 'existing' | 'handle_changed'; existing: Mini }
  | { ok: true; handle: string; status: 'lookup_failed'; reason: string; error: string }
  | { ok: true; handle: string; status: 'new'; profile: { handle: string; displayName: string | null; avatarUrl: string | null; followers: number | null; privateAccount: boolean; engagementRate: number | null; engagementSample: number; posts: number } };

export function AddAffiliate({ lookupsOn, screenshotsOn }: { lookupsOn: boolean; screenshotsOn: boolean }) {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [res, setRes] = useState<Resolved | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function preview(e?: React.FormEvent, value = input) {
    e?.preventDefault();
    setErr(''); setRes(null); setBusy(true);
    try { setRes(await api<Resolved>('/api/affiliates/resolve', { body: { input: value } })); } catch (ex) { setErr((ex as Error).message); }
    setBusy(false);
  }
  function pickFromScreenshot(handle: string) {
    setInput(handle);
    preview(undefined, handle);
  }
  async function save(manual: boolean) {
    setBusy(true); setErr('');
    try {
      const r = await api<{ id: string }>('/api/affiliates', { body: { input: res?.handle ?? input, manual } });
      router.push(`/affiliates/${r.id}`);
      router.refresh();
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <form onSubmit={preview} className="row">
        <label className="search grow">
          <span className="muted">@</span>
          <span className="sr-only">TikTok handle or profile link</span>
          <input value={input} onChange={(e) => { setInput(e.target.value); setRes(null); }} placeholder="username or tiktok.com/@username" autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn pri" disabled={busy || !input.trim()}>{busy && !res ? 'Looking up…' : 'Preview'}</button>
      </form>
      <ScreenshotReader enabled={screenshotsOn} onPick={pickFromScreenshot} />
      {!lookupsOn ? <div className="notice info"><Icon name="alert" size={14} />TikTok lookups are off until an Apify token is added. New affiliates are saved by hand and marked Needs refresh.</div> : null}
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      {busy && !res ? (
        <div className="tile row" style={{ gap: 12 }}><div className="sk" style={{ width: 52, height: 52, borderRadius: '50%' }} /><div className="grow"><div className="sk" style={{ height: 12, width: '50%', marginBottom: 8 }} /><div className="sk" style={{ height: 10, width: '30%' }} /></div></div>
      ) : null}
      {res && (res.status === 'existing' || res.status === 'handle_changed') ? (
        <div className={`tile ${res.existing.isBlacklisted ? 'edge-bad' : 'edge-accent'}`} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row" style={{ gap: 12 }}>
            <Avatar src={avatarSrc(res.existing)} name={res.existing.displayName} handle={res.existing.handle} size={52} />
            <div className="grow">
              <div style={{ fontWeight: 700 }}>@{res.existing.handle}</div>
              <div className="small muted">{res.existing.displayName} · {compact(res.existing.followers)} followers</div>
            </div>
          </div>
          <div className="small">{res.status === 'handle_changed' ? `Same TikTok account as @${res.existing.handle}, now called @${res.handle}. Saving updates the handle on the existing profile. No second person is created.` : 'Already in the directory. Nothing new will be created.'}</div>
          {res.existing.isBlacklisted ? <div className="bl-banner"><Icon name="ban" size={13} />Blacklisted: {res.existing.blacklistReason}</div> : null}
          <div className="row">
            <Link className="btn pri" href={`/affiliates/${res.existing.id}`}>Open profile</Link>
            {res.status === 'handle_changed' ? <button className="btn" onClick={() => save(false)} disabled={busy}>Update handle</button> : null}
          </div>
        </div>
      ) : null}
      {res?.status === 'new' ? (
        <div className="tile" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row" style={{ gap: 12 }}>
            <Avatar src={res.profile.avatarUrl} name={res.profile.displayName} handle={res.profile.handle} size={52} />
            <div className="grow">
              <div style={{ fontWeight: 700 }}>@{res.profile.handle}</div>
              <div className="small muted">{res.profile.displayName}</div>
            </div>
            <span className="pill t-good">New</span>
          </div>
          <div className="kv">
            <div><div className="lbl">Followers</div><div className="kpi-sm">{compact(res.profile.followers)}</div></div>
            <div><div className="lbl">Eng. rate</div><div className="kpi-sm">{pct(res.profile.engagementRate)}</div><div className="xs muted">{res.profile.engagementSample ? `Last ${res.profile.engagementSample} videos` : 'Not enough videos'}</div></div>
            <div><div className="lbl">Posts found</div><div className="kpi-sm">{res.profile.posts}</div></div>
          </div>
          {res.profile.privateAccount ? <div className="notice warn">This account is private, so videos and engagement may be missing.</div> : null}
          <div><button className="btn pri" onClick={() => save(false)} disabled={busy}>{busy ? 'Saving…' : 'Save affiliate'}</button></div>
        </div>
      ) : null}
      {res?.status === 'lookup_failed' ? (
        <div className="tile edge-warn" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700 }}>@{res.handle}</div>
          <div className="small">{res.reason === 'not_found' ? 'TikTok did not return this account. Check the spelling.' : res.error || 'We could not reach TikTok just now.'}</div>
          <div className="small muted">You can save it by hand. It will be marked Needs refresh and filled in once a lookup works.</div>
          <div><button className="btn" onClick={() => save(true)} disabled={busy}>{busy ? 'Saving…' : 'Save without TikTok data'}</button></div>
        </div>
      ) : null}
    </div>
  );
}
