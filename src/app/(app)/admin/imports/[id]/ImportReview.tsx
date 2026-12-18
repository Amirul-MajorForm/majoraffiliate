'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';
import { APPROVAL_LABEL, STATUS_LABEL } from '@/lib/format';
import { rowAction, type Decisions, type PlanRow } from '@/lib/import-shared';

type Row = Omit<PlanRow, 'personal'> & { hasPersonal: boolean };
type Sheet = { name: string; kind: 'recruitment' | 'campaign'; rows: number };
type View = 'all' | 'review' | 'warnings' | 'skipped' | 'apply';

const SUMMARY_LABEL: Record<string, string> = {
  affiliatesCreated: 'New creators',
  affiliatesMatched: 'Matched existing creators',
  campaignsCreated: 'New campaigns',
  engagementsCreated: 'New campaign entries',
  engagementsUpdated: 'Campaign entries updated',
  videosCreated: 'New videos',
  videosAlreadyTracked: 'Videos already tracked',
  recruitmentsCreated: 'New recruitment answers',
  recruitmentsUpdated: 'Recruitment answers updated',
  recruitmentsReplaced: 'Old sign-up entries replaced by campaign rows',
  contactsSaved: 'Personal detail records',
  keptManualEdits: 'Hand edits kept',
  rowsSkipped: 'Rows skipped',
  rowsWaiting: 'Rows left waiting',
};

export function ImportReview({ id, status, sheets, rows, stats, campaigns, similar, decisions: initial, summary }: {
  id: string; status: string; sheets: Sheet[]; rows: Row[]; stats: Record<string, number>; campaigns: string[]; similar: [string, string][]; decisions: Decisions; summary: Record<string, number> | null;
}) {
  const router = useRouter();
  const [d, setD] = useState<Decisions>(initial);
  const [sheet, setSheet] = useState('');
  const [view, setView] = useState<View>('all');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const editable = status === 'PREVIEW';

  const acts = useMemo(() => new Map(rows.map((r) => [r.key, rowAction(r as PlanRow, d)])), [rows, d]);
  const counts = useMemo(() => {
    let apply = 0, waiting = 0, skipped = 0;
    for (const r of rows) { const a = acts.get(r.key)!; if (a.apply) apply++; else if (a.waiting) waiting++; else skipped++; }
    return { apply, waiting, skipped, warnings: rows.filter((r) => r.warnings.length).length };
  }, [rows, acts]);
  const shown = rows.filter((r) => {
    if (sheet && r.sheet !== sheet) return false;
    const a = acts.get(r.key)!;
    if (view === 'review') return a.waiting;
    if (view === 'warnings') return r.warnings.length > 0;
    if (view === 'skipped') return !a.apply && !a.waiting;
    if (view === 'apply') return a.apply;
    return true;
  });

  async function patchRow(key: string, v: Record<string, unknown> | null) {
    const next = { ...d, rows: { ...(d.rows ?? {}) } };
    if (v === null) delete next.rows![key];
    else next.rows![key] = { ...(next.rows![key] ?? {}), ...v };
    setD(next);
    try { await api(`/api/imports/${id}`, { method: 'PATCH', body: { rows: { [key]: v } } }); } catch (e) { setErr((e as Error).message); }
  }
  async function merge(from: string, to: string | null) {
    const m = { ...(d.mergeCampaigns ?? {}) };
    if (to) m[from] = to; else delete m[from];
    setD({ ...d, mergeCampaigns: m });
    try { await api(`/api/imports/${id}`, { method: 'PATCH', body: { mergeCampaigns: { [from]: to } } }); } catch (e) { setErr((e as Error).message); }
  }
  async function apply() {
    if (!confirm(`Apply ${counts.apply} rows? ${counts.waiting ? `${counts.waiting} rows still need a decision and will be left out.` : ''}`)) return;
    setBusy('apply'); setErr('');
    try { await api(`/api/imports/${id}/apply`, { method: 'POST' }); router.refresh(); } catch (e) { setErr((e as Error).message); }
    setBusy('');
  }
  async function discard() {
    if (!confirm('Discard this preview? Nothing has been saved from it.')) return;
    setBusy('discard');
    try { await api(`/api/imports/${id}/discard`, { method: 'POST' }); router.push('/admin/imports'); } catch (e) { setErr((e as Error).message); setBusy(''); }
  }

  return (
    <>
      {summary ? (
        <section className="card pad edge-good" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ fontSize: 15 }}>Import applied</h2>
          <div className="tiles">
            {Object.entries(SUMMARY_LABEL).filter(([k]) => summary[k] != null).map(([k, l]) => <div key={k} className="tile"><div className="lbl">{l}</div><div className="kpi-sm">{summary[k]}</div></div>)}
          </div>
          <p className="small muted" style={{ margin: 0 }}>Video covers load in the background. Profiles are looked up on the weekly schedule, or open one and press Refresh data.</p>
        </section>
      ) : status === 'DISCARDED' ? <div className="notice warn">This preview was discarded. Nothing from it was saved.</div> : null}

      <div className="tiles">
        <div className="tile"><div className="lbl">Rows</div><div className="kpi">{stats.rows ?? rows.length}</div><div className="xs muted">{sheets.length} tabs</div></div>
        <div className="tile"><div className="lbl">Creators</div><div className="kpi">{stats.handles ?? 0}</div><div className="xs muted">{stats.existing ?? 0} already in directory</div></div>
        <div className="tile"><div className="lbl">Video links</div><div className="kpi">{stats.videoLinks ?? 0}</div><div className="xs muted">{stats.multiLinkCells ?? 0} cells held more than one</div></div>
        <div className="tile"><div className="lbl">Approvals</div><div className="kpi">{stats.approved ?? 0}</div><div className="xs muted">{stats.notApproved ?? 0} not approved · {stats.pending ?? 0} pending</div></div>
        <button className="tile" aria-pressed={view === 'review'} onClick={() => setView(view === 'review' ? 'all' : 'review')}><div className="lbl">Need a decision</div><div className="kpi" style={{ color: counts.waiting ? 'var(--warn)' : undefined }}>{counts.waiting}</div></button>
      </div>

      {similar.length ? (
        <section className="card pad edge-warn" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ fontSize: 14 }}>Campaign names that look alike</h3>
          <p className="small muted" style={{ margin: 0 }}>They are imported as written unless you merge them here.</p>
          {similar.map(([a, b]) => {
            const merged = d.mergeCampaigns?.[a] === b ? 'ab' : d.mergeCampaigns?.[b] === a ? 'ba' : '';
            return (
              <div key={`${a}|${b}`} className="row wrap small">
                <span>&ldquo;{a}&rdquo; and &ldquo;{b}&rdquo;</span>
                <div className="seg" role="group" aria-label="Merge choice">
                  <button aria-pressed={!merged} disabled={!editable} onClick={() => { merge(a, null); merge(b, null); }}>Keep both</button>
                  <button aria-pressed={merged === 'ab'} disabled={!editable} onClick={() => { merge(b, null); merge(a, b); }}>Use &ldquo;{b}&rdquo;</button>
                  <button aria-pressed={merged === 'ba'} disabled={!editable} onClick={() => { merge(a, null); merge(b, a); }}>Use &ldquo;{a}&rdquo;</button>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <div className="row wrap">
        <div className="seg" role="group" aria-label="Tab">
          <button aria-pressed={!sheet} onClick={() => setSheet('')}>All tabs</button>
          {sheets.map((s) => <button key={s.name} aria-pressed={sheet === s.name} onClick={() => setSheet(s.name)}>{s.name.trim()} <span className="muted">{s.rows}</span></button>)}
        </div>
        <select className="select" value={view} onChange={(e) => setView(e.target.value as View)} aria-label="Show">
          <option value="all">All rows</option>
          <option value="apply">Will apply ({counts.apply})</option>
          <option value="review">Need a decision ({counts.waiting})</option>
          <option value="warnings">With warnings ({counts.warnings})</option>
          <option value="skipped">Skipped ({counts.skipped})</option>
        </select>
      </div>

      <section className="card table-wrap" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
        <table className="t">
          <thead><tr><th>Tab · row</th><th>Creator</th><th>Campaign</th><th>Status</th><th className="num">Links</th><th>Notes</th><th>Action</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const a = acts.get(r.key)!;
              const rd = d.rows?.[r.key] ?? {};
              const cls = a.waiting ? 'row-warn' : !a.apply ? 'inactive' : undefined;
              return (
                <tr key={r.key} className={cls}>
                  <td className="small">{r.sheet.trim()}<div className="xs muted">row {r.row}</div></td>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{a.handle ? `@${a.handle}` : <span style={{ color: 'var(--bad)' }}>No handle</span>}</div>
                    <div className="xs">
                      {r.match.type === 'existing' ? <span className="pill t-info">In directory</span> : r.match.type === 'ambiguous' ? <span className="pill t-warn">Maybe @{r.match.existingHandle}</span> : <span className="pill t-good">New</span>}
                      {r.hasPersonal ? <span className="pill t-warn" style={{ marginLeft: 4 }}><Icon name="lock" size={10} /> Personal</span> : null}
                    </div>
                  </td>
                  <td className="wrapcell">{a.campaign ?? (r.kind === 'recruitment' ? <span className="muted">Recruitment</span> : <span style={{ color: 'var(--warn)' }}>Missing</span>)}{a.campaign && a.campaign !== r.campaign ? <div className="xs muted">was {r.campaign ?? 'blank'}</div> : null}</td>
                  <td>
                    {r.status ? <span className="pill t-neutral">{STATUS_LABEL[r.status]}</span> : null}
                    {r.approval ? <span className={`pill t-${r.approval === 'APPROVED' ? 'good' : r.approval === 'NOT_APPROVED' ? 'bad' : 'warn'}`}>{APPROVAL_LABEL[r.approval]}</span> : null}
                    {!r.status && !r.approval ? '\u2014' : null}
                  </td>
                  <td className="num">{r.videoLinks.length || '\u2014'}</td>
                  <td className="wrapcell xs" style={{ minWidth: 220 }}>
                    {r.warnings.map((w, i) => <div key={`w${i}`} style={{ color: 'var(--amber)' }}>⚠ {w}</div>)}
                    {r.notes.map((n, i) => <div key={`n${i}`} className="muted">{n}</div>)}
                  </td>
                  <td style={{ minWidth: 200 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {r.needs === 'campaign' || (r.kind === 'campaign' && !r.campaign) ? (
                        <input className="input" style={{ height: 28, fontSize: 12 }} list="camp-list" placeholder="Campaign for this row" defaultValue={rd.campaign ?? ''} disabled={!editable} onBlur={(e) => e.target.value !== (rd.campaign ?? '') && patchRow(r.key, { campaign: e.target.value })} />
                      ) : null}
                      {r.needs === 'match' && r.match.affiliateId ? (
                        <select className="select" style={{ height: 28, fontSize: 12 }} value={rd.match ?? ''} disabled={!editable} onChange={(e) => patchRow(r.key, { match: e.target.value || undefined })}>
                          <option value="">Same person as @{r.match.existingHandle}?</option>
                          <option value={r.match.affiliateId}>Yes, same person</option>
                          <option value="new">No, a different creator</option>
                        </select>
                      ) : null}
                      {r.needs === 'handle' && r.handle && r.linkHandle ? (
                        <select className="select" style={{ height: 28, fontSize: 12 }} value={rd.handle ?? ''} disabled={!editable} onChange={(e) => patchRow(r.key, { handle: e.target.value || undefined })}>
                          <option value="">Which handle is right?</option>
                          <option value={r.handle}>@{r.handle} (handle column)</option>
                          <option value={r.linkHandle}>@{r.linkHandle} (from the link)</option>
                        </select>
                      ) : null}
                      <label className="row xs">
                        <input type="checkbox" checked={!(rd.skip ?? r.defaultSkip)} disabled={!editable} onChange={(e) => patchRow(r.key, { skip: !e.target.checked })} />
                        {a.apply ? 'Import this row' : a.waiting ? 'Import once decided' : 'Skipped'}
                      </label>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!shown.length ? <tr><td colSpan={7} className="muted">No rows in this view.</td></tr> : null}
          </tbody>
        </table>
        <datalist id="camp-list">{campaigns.map((c) => <option key={c} value={c} />)}</datalist>
      </section>

      {err ? <div className="notice error" role="alert">{err}</div> : null}
      {editable ? (
        <div className="card pad row wrap" style={{ position: 'sticky', bottom: 12 }}>
          <div className="grow small"><strong>{counts.apply}</strong> rows will be imported · {counts.waiting ? <span style={{ color: 'var(--warn)' }}>{counts.waiting} need a decision</span> : 'none waiting'} · {counts.skipped} skipped</div>
          <button className="btn" onClick={discard} disabled={!!busy}>Discard</button>
          <button className="btn pri" onClick={apply} disabled={!!busy || !counts.apply}>{busy === 'apply' ? 'Applying…' : `Approve and import ${counts.apply} rows`}</button>
        </div>
      ) : null}
    </>
  );
}
