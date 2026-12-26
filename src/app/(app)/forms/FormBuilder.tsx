'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/components/client-fetch';
import { FormView } from '@/components/FormView';
import { Icon } from '@/components/Icon';
import { CUSTOM, hasOptions, KINDS, LINKED, newField, STARTER_FIELDS, type FieldKind, type FormField } from '@/lib/forms-shared';

import { QuestionPhoto } from './QuestionPhoto';

export type ClientOption = { id: string; name: string; campaigns: string[] };
export type FormDraft = { title: string; description: string; thankYou: string; clientId: string; campaign: string; fields: FormField[] };

const cleaned = (d: FormDraft) => ({ ...d, clientId: d.clientId || null, campaign: d.clientId ? d.campaign : null, fields: d.fields.map((f) => ({ ...f, options: f.options?.map((o) => o.trim()).filter(Boolean) })) });

export function FormBuilder({ id, initial, clients }: { id?: string; initial?: FormDraft; clients: ClientOption[] }) {
  const router = useRouter();
  const [d, setD] = useState<FormDraft>(initial ?? { title: '', description: '', thankYou: '', clientId: '', campaign: '', fields: STARTER_FIELDS });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);

  const patch = (p: Partial<FormDraft>) => { setD((c) => ({ ...c, ...p })); setSaved(false); };
  const setField = (fid: string, p: Partial<FormField>) => { setD((c) => ({ ...c, fields: c.fields.map((f) => (f.id === fid ? { ...f, ...p } : f)) })); setSaved(false); };
  const move = (i: number, by: number) => {
    const fields = [...d.fields];
    [fields[i], fields[i + by]] = [fields[i + by], fields[i]];
    patch({ fields });
  };
  // A new question goes to the end; bring it into view, ready to type.
  const [added, setAdded] = useState('');
  const add = (kind: FieldKind) => {
    const f = newField(kind, `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    patch({ fields: [...d.fields, f] });
    setAdded(f.id);
  };
  useEffect(() => {
    if (!added) return;
    const el = document.getElementById(`b-${added}`);
    el?.closest('section')?.scrollIntoView({ block: 'end' });
    (el as HTMLInputElement | null)?.focus({ preventScroll: true });
    (el as HTMLInputElement | null)?.select();
  }, [added]);
  const client = clients.find((c) => c.id === d.clientId);
  const unusedLinked = LINKED.filter((k) => !d.fields.some((f) => f.kind === k));
  const isNewCampaign = !!client && !!d.campaign.trim() && !client.campaigns.some((c) => c.toLowerCase() === d.campaign.trim().toLowerCase());

  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await api<{ id: string }>(id ? `/api/forms/${id}` : '/api/forms', { method: id ? 'PUT' : 'POST', body: cleaned(d) });
      if (id) { setSaved(true); router.refresh(); } else router.push(`/forms/${r.id}`);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="fb-grid">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        <section className="card pad fb-q">
          <h2 style={{ fontSize: 15 }}>Form details</h2>
          <label className="field"><span className="small">Title</span><input className="input" value={d.title} maxLength={160} onChange={(e) => patch({ title: e.target.value })} placeholder="e.g. Creator sign-up" /></label>
          <label className="field"><span className="small">Description (optional)</span><textarea className="textarea" rows={3} maxLength={4000} value={d.description} onChange={(e) => patch({ description: e.target.value })} /></label>
          <label className="field"><span className="small">Message after sending (optional)</span><input className="input" maxLength={1000} value={d.thankYou} onChange={(e) => patch({ thankYou: e.target.value })} placeholder="Your answers have been sent." /></label>
        </section>
        <section className="card pad fb-q">
          <h2 style={{ fontSize: 15 }}>Client and campaign</h2>
          <div className="row wrap" style={{ gap: 10, alignItems: 'flex-start' }}>
            <label className="field grow" style={{ flexBasis: 200 }}><span className="small">Client</span>
              <select className="select" value={d.clientId} onChange={(e) => patch({ clientId: e.target.value, campaign: '' })}>
                <option value="">No client</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="field grow" style={{ flexBasis: 200 }}><span className="small">Campaign</span>
              <input className="input" list="form-campaigns" value={d.campaign} maxLength={160} disabled={!d.clientId} onChange={(e) => patch({ campaign: e.target.value })} placeholder={d.clientId ? 'Type a new name or pick one' : 'Choose a client first'} />
              <datalist id="form-campaigns">{client?.campaigns.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          </div>
          <p className="help" style={{ margin: 0 }}>
            {isNewCampaign ? `"${d.campaign.trim()}" is new and will be created for ${client!.name} when you save. ` : ''}
            Only your team sees these. {id ? 'Changes apply to answers that come in from now on.' : 'Everyone who fills in the form is added here.'}
          </p>
        </section>
        <section className="card pad fb-q fb-add">
          <h2 style={{ fontSize: 15 }}>Add a question</h2>
          {unusedLinked.length ? (<><span className="help">Fills in the app for you</span><div className="row wrap">{unusedLinked.map((k) => <button type="button" key={k} className="btn sm" onClick={() => add(k)}><Icon name="plus" size={12} />{KINDS[k].name}</button>)}</div></>) : null}
          <span className="help">Your own questions</span>
          <div className="row wrap">{CUSTOM.map((k) => <button type="button" key={k} className="btn sm" onClick={() => add(k)}><Icon name="plus" size={12} />{KINDS[k].name}</button>)}</div>
        </section>
        {d.fields.map((f, i) => (
          <section key={f.id} className="card pad fb-q" aria-label={`Question ${i + 1}`}>
            <div className="row">
              <strong className="small grow">{KINDS[f.kind].name}</strong>
              <button type="button" className="btn sm icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><Icon name="up" size={13} /></button>
              <button type="button" className="btn sm icon-btn" onClick={() => move(i, 1)} disabled={i === d.fields.length - 1} aria-label="Move down"><Icon name="down" size={13} /></button>
              {f.kind !== 'handle' ? <button type="button" className="btn sm icon-btn danger" onClick={() => patch({ fields: d.fields.filter((x) => x.id !== f.id) })} aria-label="Remove question"><Icon name="trash" size={13} /></button> : null}
            </div>
            <input id={`b-${f.id}`} className="input" value={f.label} maxLength={300} onChange={(e) => setField(f.id, { label: e.target.value })} aria-label="Question" />
            <input className="input" value={f.help ?? ''} maxLength={500} onChange={(e) => setField(f.id, { help: e.target.value })} placeholder="Help text (optional)" aria-label="Help text" />
            {hasOptions(f.kind) && f.kind !== 'capability' ? (
              <label className="field"><span className="small">Options, one per line</span>
                <textarea className="textarea" rows={Math.min(8, Math.max(3, (f.options?.length ?? 0) + 1))} value={f.options?.join('\n') ?? ''} onChange={(e) => setField(f.id, { options: e.target.value.split('\n') })} />
              </label>
            ) : null}
            <QuestionPhoto image={f.image} onChange={(image) => setField(f.id, { image })} />
            <div className="row wrap">
              <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={f.required} disabled={f.kind === 'handle'} onChange={(e) => setField(f.id, { required: e.target.checked })} />Required</label>
              {KINDS[f.kind].goes ? <span className="help">{f.kind === 'handle' ? 'Always asked. ' : ''}Goes to: {KINDS[f.kind].goes}</span> : null}
            </div>
          </section>
        ))}
        {err ? <div className="notice error" role="alert">{err}</div> : null}
        <div className="row"><button type="button" className="btn pri" onClick={save} disabled={busy || !d.title.trim()}>{busy ? 'Saving…' : id ? 'Save changes' : 'Create form'}</button>{saved ? <span className="small" style={{ color: 'var(--good)' }} role="status">Saved</span> : null}</div>
      </div>
      <aside className="fb-preview" aria-label="Preview">
        <div className="small muted" style={{ marginBottom: 8 }}>Preview</div>
        <FormView title={d.title} description={d.description} thankYou={d.thankYou} fields={cleaned(d).fields} />
      </aside>
    </div>
  );
}
