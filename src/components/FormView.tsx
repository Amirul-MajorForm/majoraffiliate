'use client';
import { useState } from 'react';
import { formImageSrc, hasOptions, picksMany, type AnswerValue, type FormField } from '@/lib/forms-shared';

type Props = { title: string; description: string | null; thankYou: string | null; fields: FormField[]; token?: string };

/** The form as people see it. Without a token it is the builder's preview and sends nothing. */
export function FormView({ title, description, thankYou, fields, token }: Props) {
  const [values, setValues] = useState<Record<string, AnswerValue>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [website, setWebsite] = useState('');

  const set = (id: string, v: AnswerValue) => {
    setValues((c) => ({ ...c, [id]: v }));
    setErrors(({ [id]: _gone, ...rest }) => rest);
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true); setErr('');
    try {
      const res = await fetch(`/api/f/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers: values, website }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; errors?: Record<string, string> };
      if (res.ok) { setSent(true); window.scrollTo({ top: 0 }); }
      else {
        setErr(data.error ?? 'Could not send your answers. Try again.');
        setErrors(data.errors ?? {});
        const first = fields.find((f) => data.errors?.[f.id]);
        if (first) document.getElementById(`q-${first.id}`)?.scrollIntoView({ block: 'center' });
      }
    } catch { setErr('Could not send your answers. Check your connection and try again.'); }
    setBusy(false);
  }

  if (sent) {
    return (
      <div className="card ff-card" role="status">
        <h1 className="ff-title">Thank you</h1>
        <p className="ff-text">{thankYou || 'Your answers have been sent.'}</p>
      </div>
    );
  }
  return (
    <form className="ff" onSubmit={submit} noValidate>
      <div className="card ff-card ff-head">
        <h1 className="ff-title">{title || 'Untitled form'}</h1>
        {description ? <p className="ff-text">{description}</p> : null}
        <p className="ff-help"><span className="ff-req">*</span> Required</p>
      </div>
      {fields.map((f) => <Question key={f.id} f={f} value={values[f.id]} error={errors[f.id]} set={(v) => set(f.id, v)} preview={!token} />)}
      <label className="sr-only" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      <div><button className="btn pri ff-send" disabled={busy || !token}>{busy ? 'Sending…' : 'Submit'}</button></div>
    </form>
  );
}

function Question({ f, value, error, set, preview }: { f: FormField; value?: AnswerValue; error?: string; set: (v: AnswerValue) => void; preview: boolean }) {
  const id = `${preview ? 'p' : 'q'}-${f.id}`;
  const text = typeof value === 'string' ? value : '';
  const picked = Array.isArray(value) ? value : [];
  const group = hasOptions(f.kind) && f.kind !== 'dropdown';
  const described = [f.help ? `${id}-h` : '', error ? `${id}-e` : ''].filter(Boolean).join(' ') || undefined;
  const common = { id: `${id}-i`, 'aria-describedby': described, 'aria-invalid': !!error, 'aria-required': f.required };
  const title = <>{f.label || 'Question'}{f.required ? <span className="ff-req" aria-hidden="true"> *</span> : null}</>;
  return (
    <div className={`card ff-card${error ? ' ff-bad' : ''}`} id={id} role={group ? 'group' : undefined} aria-labelledby={group ? `${id}-l` : undefined} aria-describedby={group ? described : undefined}>
      {group ? <div className="ff-label" id={`${id}-l`}>{title}</div> : <label className="ff-label" htmlFor={`${id}-i`}>{title}</label>}
      {f.help ? <div className="ff-help" id={`${id}-h`}>{f.help}</div> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {f.image ? <img className="ff-photo" src={formImageSrc(f.image)} alt={`Photo for: ${f.label}`} /> : null}
      {group ? (
        <div className="ff-options">
          {f.options?.map((o) => (
            <label key={o} className="ff-option">
              {picksMany(f.kind)
                ? <input type="checkbox" checked={picked.includes(o)} onChange={(e) => set(e.target.checked ? [...picked, o] : picked.filter((x) => x !== o))} />
                : <input type="radio" name={id} checked={text === o} onChange={() => set(o)} />}
              <span>{o}</span>
            </label>
          ))}
        </div>
      ) : f.kind === 'dropdown' ? (
        <select className="select ff-input" value={text} onChange={(e) => set(e.target.value)} {...common}>
          <option value="">Choose</option>
          {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : f.kind === 'long' || f.kind === 'address' || f.kind === 'videos' ? (
        <textarea className="textarea ff-input" rows={3} value={text} onChange={(e) => set(e.target.value)} autoComplete={f.kind === 'address' ? 'street-address' : undefined} {...common} />
      ) : (
        <input
          className="input ff-input"
          type={f.kind === 'date' ? 'date' : f.kind === 'whatsapp' ? 'tel' : 'text'}
          autoComplete={f.kind === 'name' ? 'name' : f.kind === 'whatsapp' ? 'tel' : 'off'}
          autoCapitalize={f.kind === 'handle' ? 'none' : undefined}
          spellCheck={f.kind === 'handle' ? false : undefined}
          value={text}
          onChange={(e) => set(e.target.value)}
          {...common}
        />
      )}
      {error ? <div className="ff-error" id={`${id}-e`}>{error}</div> : null}
    </div>
  );
}
