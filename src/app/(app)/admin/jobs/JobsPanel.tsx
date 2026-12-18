'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';
import { ago, DASH } from '@/lib/format';
import type { JobStatus } from '@/lib/job-status';

type Wire = Omit<JobStatus, 'queue' | 'videos' | 'problems'> & {
  queue: Omit<JobStatus['queue'], 'oldestQueuedAt'> & { oldestQueuedAt: string | null };
  videos: Omit<JobStatus['videos'], 'latestStatsAt'> & { latestStatsAt: string | null };
  problems: (Omit<JobStatus['problems'][number], 'finishedAt'> & { finishedAt: string | null })[];
};

const TRIGGER: Record<string, string> = { stats: 'Refresh stats', manual: 'Refresh data', add: 'New affiliate', schedule: 'Scheduled', import: 'Import', download: 'Video download', metrics: 'Video stats' };

export function JobsPanel({ status: s }: { status: Wire }) {
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [router]);

  async function act(action: 'retry-downloads' | 'redownload-all' | 'run-now', confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(action);
    setMsg(null);
    try {
      const r = await api<{ count: number }>('/api/jobs/actions', { body: { action } });
      setMsg({
        ok: true,
        text:
          action === 'run-now'
            ? 'Started a pass. Watch the numbers below.'
            : `${r.count} video${r.count === 1 ? '' : 's'} queued for download. About 10 go per minute, so this takes a while.`,
      });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
    }
  }

  const cap = (n: number, of: number) => `${n.toLocaleString()} / ${of.toLocaleString()}`;
  const capHit = s.runs.month >= s.runs.monthCap;
  const stuck = s.scheduler.running && s.scheduler.startedAt && Date.now() - s.scheduler.startedAt > 10 * 60e3;
  const missing = s.videos.total - s.videos.saved - s.videos.unavailable;

  return (
    <>
      {!s.setup.apify ? <div className="notice error">No Apify token is set (APIFY_TOKEN), so nothing can refresh or download.</div> : null}
      {!s.setup.storage ? <div className="notice error">The bucket is not set up (S3_* variables), so videos can't be saved.</div> : null}
      {!s.setup.scheduler ? <div className="notice warn">The background scheduler is off (ENABLE_SCHEDULER=false). Jobs only run when something kicks them.</div> : null}
      {capHit ? <div className="notice error">This month&apos;s scraper cap is reached ({cap(s.runs.month, s.runs.monthCap)} runs), so stats refreshes and downloads are paused. Raise APIFY_MONTHLY_RUN_CAP in Railway Variables to continue.</div> : null}
      {stuck ? <div className="notice warn">The current pass has been on &quot;{s.scheduler.step}&quot; for over 10 minutes. It will be restarted automatically after 20.</div> : null}

      <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 15 }}>Right now</h2>
        <div className="tiles">
          <div className="tile"><div className="lbl">Scheduler</div><div className="kpi-sm">{s.scheduler.running ? 'Working' : 'Idle'}</div><div className="xs muted">{s.scheduler.running ? s.scheduler.step : s.scheduler.lastFinishedAt ? `Last pass ${ago(new Date(s.scheduler.lastFinishedAt))}` : 'No pass since the app started'}</div></div>
          <div className="tile"><div className="lbl">Requested, waiting</div><div className="kpi-sm">{s.queue.priority}</div><div className="xs muted">Refresh stats and Refresh data</div></div>
          <div className="tile"><div className="lbl">Background, waiting</div><div className="kpi-sm">{s.queue.other}</div><div className="xs muted">{s.queue.oldestQueuedAt ? `Oldest from ${ago(new Date(s.queue.oldestQueuedAt))}` : 'Nothing queued'}</div></div>
          <div className="tile"><div className="lbl">Running</div><div className="kpi-sm">{s.queue.running}</div></div>
          <div className="tile"><div className="lbl">Scraper runs this hour</div><div className="kpi-sm">{cap(s.runs.hour, s.runs.hourCap)}</div><div className="xs muted">Profile lookups only</div></div>
          <div className="tile"><div className="lbl">Scraper runs this month</div><div className="kpi-sm" style={capHit ? { color: 'var(--bad)' } : undefined}>{cap(s.runs.month, s.runs.monthCap)}</div><div className="xs muted">Everything counts here</div></div>
        </div>
        {s.scheduler.lastError ? <div className="small muted">Last error: {s.scheduler.lastError}</div> : null}
        <div><button type="button" className="btn" onClick={() => act('run-now')} disabled={!!busy}><Icon name="refresh" size={14} />{busy === 'run-now' ? 'Starting…' : 'Run a pass now'}</button></div>
      </section>

      <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 15 }}>Client videos</h2>
        <div className="tiles">
          <div className="tile"><div className="lbl">In campaigns</div><div className="kpi-sm">{s.videos.total}</div></div>
          <div className="tile"><div className="lbl">Saved to the bucket</div><div className="kpi-sm">{s.videos.saved}</div></div>
          <div className="tile"><div className="lbl">Waiting to download</div><div className="kpi-sm">{s.videos.waiting}</div></div>
          <div className="tile"><div className="lbl">Gave up after 3 tries</div><div className="kpi-sm">{s.videos.gaveUp}</div></div>
          <div className="tile"><div className="lbl">Deleted or private</div><div className="kpi-sm">{s.videos.unavailable}</div></div>
          <div className="tile"><div className="lbl">Link not usable yet</div><div className="kpi-sm">{s.videos.unresolved}</div><div className="xs muted">Short links still being opened</div></div>
          <div className="tile"><div className="lbl">No stats yet</div><div className="kpi-sm">{s.videos.noStats}</div><div className="xs muted">{s.videos.latestStatsAt ? `Newest stats ${ago(new Date(s.videos.latestStatsAt))}` : DASH}</div></div>
        </div>
        {s.downloadErrors.length ? (
          <div className="small">
            <div className="lbl" style={{ marginBottom: 4 }}>Why downloads failed</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{s.downloadErrors.map((e) => <li key={e.error}>{e.count} × {e.error}</li>)}</ul>
          </div>
        ) : null}
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn pri" onClick={() => act('retry-downloads')} disabled={!!busy || missing <= 0}>
            <Icon name="refresh" size={14} />{busy === 'retry-downloads' ? 'Queuing…' : `Retry missing downloads${missing > 0 ? ` (${missing})` : ''}`}
          </button>
          <button type="button" className="btn" onClick={() => act('redownload-all', `Download all ${s.videos.total - s.videos.unavailable} client videos again? Each one uses the downloader again (it counts toward the monthly cap, about 1 run per 10 videos). Saved copies keep playing until the new one lands.`)} disabled={!!busy || !s.videos.total}>
            {busy === 'redownload-all' ? 'Queuing…' : 'Re-download all'}
          </button>
        </div>
        {msg ? <div className={`notice ${msg.ok ? 'info' : 'error'}`} role="status">{msg.text}</div> : null}
      </section>

      <section className="card table-wrap">
        <table className="t">
          <thead><tr><th>Recent problems</th><th>Result</th><th>Reason</th><th>When</th></tr></thead>
          <tbody>
            {s.problems.length ? s.problems.map((p) => (
              <tr key={p.id}>
                <td>{TRIGGER[p.trigger] ?? p.trigger}{p.kind === 'PROFILE' ? ' (profile)' : ''}</td>
                <td><span className={`pill t-${p.status === 'FAILED' ? 'bad' : 'warn'}`}>{p.status === 'FAILED' ? 'Failed' : 'Skipped'}</span></td>
                <td className="small" style={{ maxWidth: 520 }}>{p.error ?? DASH}</td>
                <td className="small">{p.finishedAt ? ago(new Date(p.finishedAt)) : DASH}</td>
              </tr>
            )) : <tr><td colSpan={4} className="muted">No failed or skipped jobs.</td></tr>}
          </tbody>
        </table>
      </section>
    </>
  );
}
