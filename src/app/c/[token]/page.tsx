import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { VideoGrid } from '@/components/VideoGrid';
import { PortalTalentList } from '@/components/PortalTalentList';
import { Icon } from '@/components/Icon';
import { BLOCK, Masked, maskText } from '@/components/mask';
import { compact, dateTime, pct } from '@/lib/format';
import { DEMO_TOKEN, demoPortal, portalForShare } from '@/lib/portal';

type Props = { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  return {
    title: token === DEMO_TOKEN ? 'Campaign results (demo)' : 'Campaign results',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

/**
 * What a client sees from their link: creators to approve and follow, their campaigns, the videos
 * creators made and the public numbers on them. No sign-in, no team controls, no personal details.
 */
export default async function ClientView({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const p = token === DEMO_TOKEN ? demoPortal(sp.campaign) : await portalForShare(token, sp.campaign);
  if (!p) notFound();
  // "Hide brand names" lives in the address (?blur=1), so a link can be sent already hidden.
  const blur = sp.blur === '1';
  const mask = blur ? p.brandNames : undefined;
  const base = `/c/${encodeURIComponent(p.token)}`;
  const href = (campaign: string | null, hide = blur) => {
    const q = new URLSearchParams();
    if (campaign) q.set('campaign', campaign);
    if (hide) q.set('blur', '1');
    const qs = q.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const s = p.stats;
  const top = p.creators.slice(0, 8);
  // Masked here on the server, so the real names never reach the browser while hidden.
  const hide = (t: string | null | undefined) => (t && mask ? maskText(t, mask, BLOCK) : t ?? null);
  const videos = mask ? p.videos.map((v) => ({ ...v, caption: hide(v.caption), context: hide(v.context), authorHandle: hide(v.authorHandle) })) : p.videos;
  const talent = mask ? p.talent.map((t) => ({ ...t, handle: hide(t.handle)!, campaign: hide(t.campaign)!, note: hide(t.note), profileUrl: '', avatar: null })) : p.talent;
  return (
    <div className="portal">
      <header className="portal-top">
        <div className="portal-brand"><span className="sb-mark">M</span><span>MajorForm</span><span className="muted">Creator campaigns</span></div>
        <div className="portal-actions">
          {p.demo ? <span className="pill t-warn">Demo with made-up data</span> : null}
          <Link className="btn sm" href={href(p.picked?.id ?? null, !blur)} scroll={false} aria-pressed={blur}>
            <Icon name={blur ? 'eye' : 'eyeOff'} size={13} />{blur ? 'Show brand names' : 'Hide brand names'}
          </Link>
        </div>
      </header>
      <main className="portal-main">
        <div>
          <div className="lbl">Campaign results for</div>
          <h1 className="portal-title"><Masked names={mask} text={p.clientName} /></h1>
          <div className="small muted">
            {p.campaigns.length} campaign{p.campaigns.length === 1 ? '' : 's'} · {p.total} video{p.total === 1 ? '' : 's'}
            {p.updatedAt ? ` · Stats updated ${dateTime(p.updatedAt)}` : ''}
          </div>
        </div>
        {p.campaigns.length ? (
          <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Campaign">
            <Link href={href(null)} className="chip" aria-pressed={!p.picked} scroll={false}>All campaigns ({p.total})</Link>
            {p.campaigns.map((k) => (
              <Link key={k.id} href={href(k.id)} className="chip" aria-pressed={p.picked?.id === k.id} scroll={false}><Masked names={mask} text={k.name} /> ({k.videos})</Link>
            ))}
          </div>
        ) : null}
        {talent.length ? <PortalTalentList key={p.picked?.id ?? 'all'} items={talent} token={p.token} showCampaign={!p.picked} masked={!!mask} /> : null}
        <div className="tiles">
          <div className="tile"><div className="lbl">Videos</div><div className="kpi">{s.videos}</div><div className="xs muted">Live on TikTok</div></div>
          <div className="tile"><div className="lbl">Creators</div><div className="kpi">{s.creators}</div><div className="xs muted">Posted for you</div></div>
          <div className="tile"><div className="lbl">Video views</div><div className="kpi">{compact(s.views)}</div><div className="xs muted">Across all videos</div></div>
          <div className="tile"><div className="lbl">Likes</div><div className="kpi">{compact(s.likes)}</div><div className="xs muted">{compact(s.comments)} comments</div></div>
          <div className="tile"><div className="lbl">Shares</div><div className="kpi">{compact(s.shares)}</div></div>
          <div className="tile" title="Likes, comments and shares divided by views"><div className="lbl">Eng. rate</div><div className="kpi">{pct(s.er)}</div><div className="xs muted">By views</div></div>
        </div>
        <div className="portal-grid">
          <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <h3 style={{ fontSize: 14 }}><Masked names={mask} text={p.picked ? p.picked.name : 'All campaigns'} /> ({p.videos.length})</h3>
            <VideoGrid items={videos} empty="No videos are live for this campaign yet." share={p.demo ? undefined : p.token} />
          </section>
          {top.length ? (
            <section className="card table-wrap" style={{ alignSelf: 'start' }}>
              <div style={{ padding: '12px 12px 6px' }}><h3 style={{ fontSize: 14 }}>Top creators</h3><div className="xs muted">By video views</div></div>
              <table className="t">
                <thead><tr><th>Creator</th><th className="num">Videos</th><th className="num">Views</th><th className="num">Eng. rate</th></tr></thead>
                <tbody>
                  {top.map((c) => (
                    <tr key={c.handle}><td style={{ color: 'var(--text-primary)', fontWeight: 600 }}><Masked names={mask} text={`@${c.handle}`} /></td><td className="num">{c.videos}</td><td className="num">{compact(c.views)}</td><td className="num">{pct(c.er, 1)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
        </div>
        <footer className="xs muted portal-foot">Numbers come from TikTok&apos;s public counts and are refreshed regularly. Prepared by MajorForm.</footer>
      </main>
    </div>
  );
}
