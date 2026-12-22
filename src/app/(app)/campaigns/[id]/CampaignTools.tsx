'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Avatar } from '@/components/Avatar';
import { avatarSrc } from '@/lib/avatar-src';
import { Icon } from '@/components/Icon';
import { VideoLinksForm } from '@/components/VideoLinksForm';
import { Dialog } from '@/components/Dialog';
import { compact, date, STATUS_LABEL } from '@/lib/format';

type Hit = { id: string; handle: string; displayName: string | null; avatarUrl: string | null; followers: number | null; isBlacklisted: boolean; blacklistReason: string | null; blacklistedBy: string | null; blacklistedAt: string | null };

export function CampaignTools({ campaignId, products }: { campaignId: string; products: { id: string; name: string }[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<'' | 'creator' | 'videos' | 'product'>('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [pick, setPick] = useState<Hit | null>(null);
  const [status, setStatus] = useState('SHORTLISTED');
  const [prods, setProds] = useState<string[]>([]);
  const [override, setOverride] = useState('');
  const [newProduct, setNewProduct] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'creator' || pick) return;
    const t = setTimeout(async () => {
      try { setHits((await api<{ affiliates: Hit[] }>(`/api/affiliates?q=${encodeURIComponent(q)}`)).affiliates); } catch { setHits([]); }
    }, 200);
    return () => clearTimeout(t);
  }, [q, mode, pick]);

  async function addCreator() {
    if (!pick) return;
    setBusy(true); setErr('');
    try {
      await api('/api/engagements', { body: { campaignId, affiliateId: pick.id, status, productIds: prods, overrideReason: override.trim() || undefined } });
      setPick(null); setQ(''); setOverride(''); setProds([]);
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function addProduct() {
    setBusy(true); setErr('');
    try { await api(`/api/campaigns/${campaignId}`, { method: 'PATCH', body: { addProduct: newProduct } }); setNewProduct(''); router.refresh(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const toggle = (m: typeof mode) => { setMode(mode === m ? '' : m); setErr(''); };

  return (
    <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row wrap">
        <button className="btn pri" onClick={() => toggle('creator')} aria-expanded={mode === 'creator'}><Icon name="plus" size={14} />Add creator</button>
        <button className="btn" onClick={() => toggle('videos')} aria-expanded={mode === 'videos'}><Icon name="link" size={14} />Add video links</button>
        <button className="btn" onClick={() => toggle('product')} aria-expanded={mode === 'product'}>Add product</button>
      </div>
      {mode === 'creator' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          {!pick ? (
            <>
              <label className="search" style={{ maxWidth: 380 }}><Icon name="search" size={14} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the directory by handle or name" aria-label="Search creators" /></label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 520 }}>
                {hits.map((h) => (
                  <button key={h.id} className="tile row" onClick={() => setPick(h)} style={{ gap: 10 }}>
                    <Avatar src={avatarSrc(h)} name={h.displayName} handle={h.handle} size={30} />
                    <span className="grow"><strong>@{h.handle}</strong> <span className="muted small">{h.displayName} · {compact(h.followers)}</span></span>
                    {h.isBlacklisted ? <span className="pill t-bad">Blacklisted</span> : null}
                  </button>
                ))}
                {q && !hits.length ? <div className="small muted">No match. <a href="/add">Add them to the directory first.</a></div> : null}
              </div>
            </>
          ) : (
            <>
              <div className="tile row" style={{ gap: 10, maxWidth: 520 }}>
                <Avatar src={avatarSrc(pick)} name={pick.displayName} handle={pick.handle} size={34} />
                <span className="grow"><strong>@{pick.handle}</strong><div className="small muted">{pick.displayName}</div></span>
                <button className="btn sm" onClick={() => setPick(null)}>Change</button>
              </div>
              {pick.isBlacklisted ? (
                <div className="notice error" style={{ flexDirection: 'column', maxWidth: 520 }} role="alert">
                  <strong><Icon name="ban" size={13} /> @{pick.handle} is blacklisted</strong>
                  <div>{pick.blacklistReason}</div>
                  <div className="xs">By {pick.blacklistedBy} on {date(pick.blacklistedAt)}</div>
                  <input className="input" style={{ width: '100%' }} placeholder="Reason for adding them anyway (recorded on this campaign)" value={override} onChange={(e) => setOverride(e.target.value)} />
                </div>
              ) : null}
              <div className="row wrap">
                <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
                  {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                {products.map((p) => (
                  <button key={p.id} type="button" className="chip" aria-pressed={prods.includes(p.id)} onClick={() => setProds(prods.includes(p.id) ? prods.filter((x) => x !== p.id) : [...prods, p.id])}>{p.name}</button>
                ))}
              </div>
              <div><button className="btn pri" onClick={addCreator} disabled={busy || (pick.isBlacklisted && override.trim().length < 3)}>{busy ? 'Adding…' : `Add @${pick.handle}`}</button></div>
            </>
          )}
        </div>
      ) : null}
      {mode === 'videos' ? (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, maxWidth: 720 }}>
          <VideoLinksForm campaignId={campaignId} compactMode />
          <p className="help">Each video is linked to the creator whose handle is in the link. Creators not in the directory yet stay unlinked until you add them.</p>
        </div>
      ) : null}
      {mode === 'product' ? (
        <div className="row" style={{ borderTop: '1px solid var(--border)', paddingTop: 10, maxWidth: 460 }}>
          <input className="input grow" value={newProduct} onChange={(e) => setNewProduct(e.target.value)} placeholder="Product name" aria-label="Product name" />
          <button className="btn pri" onClick={addProduct} disabled={busy || !newProduct.trim()}>Add</button>
        </div>
      ) : null}
      {err ? <div className="notice error" role="alert">{err}</div> : null}
    </section>
  );
}

/** Add video links for one creator on this campaign, from their row. */
export function RowVideoLinks({ campaignId, affiliateId, handle, blacklisted }: { campaignId: string; affiliateId: string; handle: string; blacklisted: { reason: string | null } | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn sm icon-btn" onClick={() => setOpen(true)} title={`Add video links for @${handle}`} aria-label={`Add video links for @${handle}`}>
        <Icon name="plus" size={13} />
      </button>
      {open ? (
        <Dialog title={`Video links for @${handle}`} onClose={() => setOpen(false)} width={620}>
          <p className="small muted" style={{ margin: 0 }}>Paste one or more TikTok links by @{handle}. They are added to this campaign, and the creator moves to Content posted.</p>
          <VideoLinksForm
            affiliateId={affiliateId}
            campaignId={campaignId}
            blacklisted={blacklisted ? { handle, reason: blacklisted.reason } : null}
            compactMode
            onSaved={(n) => { if (n) setTimeout(() => setOpen(false), 1200); }}
          />
        </Dialog>
      ) : null}
    </>
  );
}
