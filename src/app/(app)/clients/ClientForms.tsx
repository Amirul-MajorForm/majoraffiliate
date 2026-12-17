'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';

export function NewClient() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    try { await api('/api/clients', { body: { name } }); setOpen(false); setName(''); router.refresh(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <>
      <button className="btn pri" onClick={() => setOpen(true)}><Icon name="plus" size={14} />New client</button>
      {open ? (
        <Dialog title="New client" onClose={() => setOpen(false)} width={420}>
          <label className="field"><span className="lbl">Client name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && save()} /></label>
          {err ? <div className="notice error">{err}</div> : null}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn pri" onClick={save} disabled={!name.trim()}>Create client</button></div>
        </Dialog>
      ) : null}
    </>
  );
}

export function NewCampaign({ clientId, clientName }: { clientId: string; clientName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [products, setProducts] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    try {
      const r = await api<{ id: string }>('/api/campaigns', { body: { clientId, name, startDate: start || null, endDate: end || null, products: products.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) } });
      router.push(`/campaigns/${r.id}`);
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}><Icon name="plus" size={14} />New campaign</button>
      {open ? (
        <Dialog title={`New campaign for ${clientName}`} onClose={() => setOpen(false)} width={460}>
          <label className="field"><span className="lbl">Campaign name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. January Affiliate 2027" /></label>
          <div className="row" style={{ gap: 10 }}>
            <label className="field grow"><span className="lbl">Starts</span><input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label className="field grow"><span className="lbl">Ends</span><input className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          <label className="field"><span className="lbl">Products</span><textarea className="textarea" rows={3} value={products} onChange={(e) => setProducts(e.target.value)} placeholder="One per line or comma separated" /></label>
          {err ? <div className="notice error">{err}</div> : null}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn pri" onClick={save} disabled={!name.trim()}>Create campaign</button></div>
        </Dialog>
      ) : null}
    </>
  );
}
