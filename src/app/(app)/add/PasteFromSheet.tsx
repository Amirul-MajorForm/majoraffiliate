'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';

type Cell = string | { text: string; href?: string };

/** Google Sheets copies a <table> as HTML, which keeps links behind display text. */
function fromHtml(html: string): Cell[][] | null {
  if (!/<table/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const rows: Cell[][] = [];
  doc.querySelectorAll('tr').forEach((tr) => {
    const cells: Cell[] = [];
    tr.querySelectorAll('td, th').forEach((td) => {
      td.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
      const text = (td.textContent ?? '').replace(/\u00a0/g, ' ').trim();
      const a = td.querySelector('a[href]');
      const href = a?.getAttribute('href') ?? undefined;
      cells.push(href && /^https?:/i.test(href) ? { text, href } : text);
    });
    rows.push(cells);
  });
  return rows.length ? rows : null;
}

/** Tab-separated text, with Sheets' quoting for cells that hold line breaks or tabs. */
function fromTsv(raw: string): Cell[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === '"' && raw[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const textOf = (c: Cell) => (typeof c === 'string' ? c : c.text);
const HANDLE_HEADER = /handle|tiktok|username|account/i;

export function PasteFromSheet({ clients }: { clients: string[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Cell[][] | null>(null);
  const [raw, setRaw] = useState('');
  const [client, setClient] = useState('');
  const [sheet, setSheet] = useState('');
  const [personal, setPersonal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const html = fromHtml(e.clipboardData.getData('text/html'));
    const plain = e.clipboardData.getData('text/plain');
    const got = html ?? fromTsv(plain);
    if (!got.length) return;
    e.preventDefault();
    setRows(got);
    setRaw(`${got.length} row${got.length === 1 ? '' : 's'} pasted`);
    setErr('');
  }
  function clear() { setRows(null); setRaw(''); setErr(''); }

  // Only the header row is shown back, so names and numbers in the rows stay off the screen.
  const header = rows?.slice(0, 6).find((r) => r.some((c) => HANDLE_HEADER.test(textOf(c))));
  const dataRows = rows ? rows.length - (header ? rows.indexOf(header) + 1 : 0) : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = rows ?? fromTsv(raw);
    if (!body.length) return;
    setBusy(true); setErr('');
    try {
      const r = await api<{ id: string; sameFileAppliedAt: string | null }>('/api/imports/paste', { body: { clientName: client.trim(), sheetName: sheet.trim() || undefined, includePersonal: personal, rows: body } });
      router.push(`/admin/imports/${r.id}${r.sameFileAppliedAt ? '?again=1' : ''}`);
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label className="field">
        <span className="lbl">Rows from Google Sheets</span>
        <textarea
          className="textarea"
          rows={4}
          placeholder="In the sheet, select the header row and the rows you want (or click the corner to select the whole tab), copy, then paste here."
          value={raw}
          readOnly={!!rows}
          onPaste={onPaste}
          onChange={(e) => setRaw(e.target.value)}
        />
      </label>
      {rows ? (
        <div className="notice info small" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <strong className="grow">{header ? `${dataRows} row${dataRows === 1 ? '' : 's'} with these columns:` : `${rows.length} row${rows.length === 1 ? '' : 's'}, no header row found`}</strong>
            <button type="button" className="btn sm" onClick={clear}>Clear</button>
          </div>
          {header ? (
            <div className="row wrap" style={{ gap: 4 }}>{header.map(textOf).filter(Boolean).map((h, i) => <span key={i} className="pill t-neutral">{h.length > 40 ? `${h.slice(0, 40)}…` : h}</span>)}</div>
          ) : <span>Treated as a list of handles or profile links (first column). To bring in names, numbers or status too, copy the header row as well.</span>}
        </div>
      ) : null}
      <div className="row wrap" style={{ gap: 8, alignItems: 'flex-start' }}>
        <label className="field grow" style={{ minWidth: 160 }}>
          <span className="lbl">Client</span>
          <input className="input" list="paste-client-list" value={client} onChange={(e) => setClient(e.target.value)} placeholder="e.g. Mentholatum" required />
          <datalist id="paste-client-list">{clients.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="field grow" style={{ minWidth: 160 }}>
          <span className="lbl">Tab name</span>
          <input className="input" value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="e.g. Tele Blast -Sept" maxLength={100} />
        </label>
      </div>
      <span className="help" style={{ marginTop: -4 }}>Use the tab&apos;s own name. Pasting the same tab again later updates the same creators instead of adding them twice. On tracker tabs it&apos;s also the campaign name.</span>
      <label className="row small" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} style={{ marginTop: 2 }} />
        <span>Bring in names, WhatsApp numbers and addresses. <span className="muted">Shown only on each creator&apos;s profile, never in lists or search.</span></span>
      </label>
      {err ? <div className="notice error small" role="alert">{err}</div> : null}
      <div><button className="btn pri" disabled={busy || !(rows || raw.trim()) || !client.trim()}><Icon name="upload" size={14} />{busy ? 'Reading rows…' : 'Preview rows'}</button></div>
      <p className="help" style={{ margin: 0 }}>Nothing is saved yet. You&apos;ll see the same preview as a workbook upload, with new, existing and blacklisted creators, before you apply.</p>
    </form>
  );
}
