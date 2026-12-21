'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { api } from './client-fetch';
import { compact, date, DASH } from '@/lib/format';
import { Blocks, BLOCK } from './mask';

export type VideoItem = {
  id: string;
  videoId: string | null;
  url: string;
  canonicalUrl: string | null;
  coverUrl: string | null;
  caption: string | null;
  postedAt: string | null;
  views: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  state?: 'PENDING' | 'OK' | 'UNAVAILABLE' | 'INVALID';
  error?: string | null;
  isPinned?: boolean;
  isAd?: boolean;
  context?: string | null; // e.g. "Client · Campaign"
  authorHandle?: string | null;
  tracked?: boolean; // TrackedVideo (can re-check / remove)
  file?: 'saved' | 'saving' | 'failed' | null; // saved copy in our bucket (client videos only)
  fileError?: string | null; // why the last save failed, if it did
  campaignId?: string | null; // tracked videos: the campaign it was made for
  demo?: boolean; // made-up video on the demo client view: nothing to play or open
};

/**
 * Covers only. Nothing plays until someone clicks. Client videos with a saved copy play from our
 * own bucket; everything else opens TikTok's official embed player. "Open on TikTok" is always there.
 */
export function VideoGrid({ items, empty, canManage = false, share }: { items: VideoItem[]; empty: string; canManage?: boolean; share?: string }) {
  const [open, setOpen] = useState<VideoItem | null>(null);
  if (!items.length) return <div className="empty">{empty}</div>;
  return (
    <>
      <div className="vgrid">
        {items.map((v) => {
          const broken = v.state === 'UNAVAILABLE' || v.state === 'INVALID';
          return (
            <button key={v.id} className="vtile" onClick={() => setOpen(v)} aria-label={`Open video${v.caption ? `: ${v.caption.replaceAll(BLOCK, 'x').slice(0, 60)}` : ''}`}>
              {v.coverUrl && !broken ? (
                <span className="vthumb">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={v.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
                  <span className="tags">
                    {v.isPinned ? <span className="pill t-neutral">Pinned</span> : null}
                    {v.isAd ? <span className="pill t-neutral">Ad</span> : null}
                    {v.state === 'PENDING' ? <span className="pill t-warn">Checking</span> : null}
                  </span>
                  <span className="play" style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(15,23,42,.55)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="play" size={16} /></span>
                  <span className="bar"><span>▶ {compact(v.views ? Number(v.views) : null)}</span><span>♥ {compact(v.likes)}</span></span>
                </span>
              ) : (
                <span className="vthumb fallback">
                  <Icon name={broken ? 'alert' : 'video'} size={22} />
                  <span className="small" style={{ fontWeight: 600 }}>{broken ? 'Video unavailable' : v.state === 'PENDING' ? 'Checking link' : 'No cover yet'}</span>
                  <span className="xs muted">{broken ? 'Record kept. Open on TikTok to check.' : 'Click to open'}</span>
                </span>
              )}
              <span className="vcap ellipsis"><Blocks text={v.caption || v.context || (v.videoId ? `Video ${v.videoId.slice(-6)}` : 'Video link')} /></span>
              <span className="xs muted ellipsis"><Blocks text={v.context && v.caption ? `${v.context} · ` : ''} />{date(v.postedAt)}</span>
            </button>
          );
        })}
      </div>
      {open ? <Player v={open} onClose={() => setOpen(null)} canManage={canManage && !share} share={share} /> : null}
    </>
  );
}

/** `share` is the client link's token: the client view plays saved copies through it and says nothing about our storage. */
function Player({ v, onClose, canManage, share }: { v: VideoItem; onClose: () => void; canManage: boolean; share?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const link = v.canonicalUrl || v.url;
  const canEmbed = !!v.videoId && v.state !== 'INVALID';
  async function recheck() {
    setBusy('check');
    try {
      const r = await api<{ state: string; error?: string }>(`/api/videos/${v.id}`, { method: 'POST' });
      setMsg(r.state === 'OK' ? 'Checked. Video is available.' : r.error || 'Still unavailable.');
      router.refresh();
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  }
  async function remove() {
    if (!confirm('Remove this video from tracked work? The TikTok video itself is not affected.')) return;
    setBusy('remove');
    try {
      await api(`/api/videos/${v.id}`, { method: 'DELETE' });
      onClose();
      router.refresh();
    } catch (e) { setMsg((e as Error).message); setBusy(''); }
  }
  return (
    <Dialog title={v.authorHandle ? <Blocks text={`@${v.authorHandle}`} /> : 'Video'} onClose={onClose} width={760}>
      <div className="row wrap" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div className="player" style={{ borderRadius: 10, overflow: 'hidden' }}>
          {v.demo ? (
            <div style={{ position: 'relative', height: '100%' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {v.coverUrl ? <img src={v.coverUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : null}
              <div className="small" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, padding: '8px 10px', borderRadius: 8, background: 'rgba(15,23,42,.7)', color: '#fff', textAlign: 'center' }}>Sample video. In a live client view the creator&apos;s video plays here.</div>
            </div>
          ) : v.file === 'saved' ? (
            <video
              src={`/api/videos/${v.id}/file${share ? `?s=${encodeURIComponent(share)}` : ''}`}
              poster={v.coverUrl ?? undefined}
              controls
              autoPlay
              playsInline
              preload="metadata"
              style={{ width: '100%', height: '100%', background: '#000', display: 'block' }}
            />
          ) : canEmbed ? (
            <iframe
              src={`https://www.tiktok.com/player/v1/${v.videoId}?autoplay=0&rel=0&description=1&music_info=0`}
              title="TikTok video player"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#cbd5e1', padding: 20, textAlign: 'center' }}>
              <Icon name="alert" size={22} />
              <span className="small">This link cannot be played here yet.</span>
            </div>
          )}
        </div>
        <div className="grow" style={{ minWidth: 220, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {v.caption ? <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}><Blocks text={v.caption} /></p> : null}
          {v.context ? <div className="small muted"><Blocks text={v.context} /></div> : null}
          <div className="kv">
            <div><div className="lbl">Views</div><div className="kpi-sm">{compact(v.views ? Number(v.views) : null)}</div></div>
            <div><div className="lbl">Likes</div><div className="kpi-sm">{compact(v.likes)}</div></div>
            <div><div className="lbl">Comments</div><div className="kpi-sm">{compact(v.comments)}</div></div>
            <div><div className="lbl">Shares</div><div className="kpi-sm">{compact(v.shares)}</div></div>
          </div>
          <div className="small muted">Posted {v.postedAt ? date(v.postedAt) : DASH}</div>
          {canManage && v.tracked ? <MoveVideo v={v} onMoved={(text) => { setMsg(text); router.refresh(); }} /> : null}
          {v.state === 'UNAVAILABLE' ? <div className="notice warn">TikTok says this video is unavailable. It may be private or removed. The record stays here.</div> : null}
          {msg ? <div className="notice info" role="status">{msg}</div> : null}
          <div className="row wrap">
            {v.demo ? null : <a className="btn pri" href={link} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />Open on TikTok</a>}
            {canManage && v.tracked ? <button className="btn" onClick={recheck} disabled={!!busy}>{busy === 'check' ? 'Checking…' : 'Check again'}</button> : null}
            {canManage && v.tracked ? <button className="btn danger" onClick={remove} disabled={!!busy}>Remove</button> : null}
          </div>
          {share || v.demo ? null : <p className="help" style={{ margin: 0 }}>
            {v.file === 'saved'
              ? 'Playing the copy saved in our own storage.'
              : v.file === 'saving'
                ? "A copy is being saved so it can play here. Until then this uses TikTok's player, which won't play videos with TikTok Shop links on a computer."
                : v.file === 'failed'
                  ? "We couldn't save a copy of this video. TikTok's player won't play videos with TikTok Shop links on a computer, so use Open on TikTok for those."
                  : "Plays in TikTok's own player. Videos with TikTok Shop links won't play here on a computer, so use Open on TikTok for those."}
            {v.file !== 'saved' && v.fileError ? <><br />Last save attempt failed: {v.fileError}</> : null}
          </p>}
        </div>
      </div>
    </Dialog>
  );
}

type ClientOpt = { id: string; name: string; campaigns: { id: string; name: string }[] };

/** Pick the client and campaign a tracked video belongs to. */
function MoveVideo({ v, onMoved }: { v: VideoItem; onMoved: (text: string) => void }) {
  const [clients, setClients] = useState<ClientOpt[] | null>(null);
  const [clientId, setClientId] = useState('');
  const [campaignId, setCampaignId] = useState(v.campaignId ?? '');
  const [saved, setSaved] = useState(v.campaignId ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    api<{ clients: ClientOpt[] }>('/api/campaigns')
      .then((r) => {
        setClients(r.clients);
        setClientId(r.clients.find((c) => c.campaigns.some((k) => k.id === v.campaignId))?.id ?? '');
      })
      .catch((e) => setErr((e as Error).message));
  }, [v.campaignId]);

  const client = clients?.find((c) => c.id === clientId);

  async function newCampaign() {
    if (!client) return;
    const name = prompt(`New campaign for ${client.name}:`)?.trim();
    if (!name) return;
    setBusy(true); setErr('');
    try {
      const r = await api<{ id: string }>('/api/campaigns', { body: { clientId: client.id, name } });
      setClients((cur) => cur?.map((c) => (c.id === client.id ? { ...c, campaigns: [{ id: r.id, name }, ...c.campaigns] } : c)) ?? cur);
      setCampaignId(r.id);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function save() {
    setBusy(true); setErr('');
    try {
      await api(`/api/videos/${v.id}`, { method: 'PATCH', body: { campaignId: campaignId || null } });
      setSaved(campaignId);
      const k = client?.campaigns.find((c) => c.id === campaignId);
      onMoved(k && client ? `Moved to ${client.name} · ${k.name}.` : 'Taken out of its campaign.');
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  if (!clients) return err ? <div className="notice error small">{err}</div> : <div className="sk" style={{ height: 34 }} />;
  return (
    <div className="move-video">
      <div className="lbl">Client and campaign</div>
      <div className="row wrap" style={{ gap: 6 }}>
        <select className="select" aria-label="Client" value={clientId} onChange={(e) => { setClientId(e.target.value); setCampaignId(''); }} disabled={busy}>
          <option value="">No client</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select
          className="select"
          aria-label="Campaign"
          value={campaignId}
          onChange={(e) => (e.target.value === '__new' ? newCampaign() : setCampaignId(e.target.value))}
          disabled={busy || !client}
        >
          <option value="">{client ? (client.campaigns.length ? 'Pick a campaign' : 'No campaigns yet') : 'Pick a client first'}</option>
          {client?.campaigns.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          {client ? <option value="__new">+ New campaign…</option> : null}
        </select>
        <button type="button" className="btn sm" onClick={save} disabled={busy || campaignId === saved || (!!clientId && !campaignId)}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
      {clientId && !campaignId ? <div className="xs muted">Videos belong to a client through a campaign. Pick one, or add a new one.</div> : null}
      {err ? <div className="xs" style={{ color: 'var(--bad)' }}>{err}</div> : null}
    </div>
  );
}
