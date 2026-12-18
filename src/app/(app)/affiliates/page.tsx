import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { OPEN_USER } from '@/lib/auth';
import { affiliateOrder, affiliateWhere, filtersToQuery, parseFilters, type Filters } from '@/lib/directory';
import { PageHeader } from '@/components/Shell';
import { Icon } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { Caps } from '@/components/Caps';
import { DataPill, StatusPill } from '@/components/Pill';
import { FilterBar } from './FilterBar';
import { ScrollKeeper } from './ScrollKeeper';
import { RefreshNeeded } from './RefreshNeeded';
import { CapabilitySelect, TileBlacklist } from './TileControls';
import { NEEDS_LOOKUP } from '@/lib/affiliates';
import { config } from '@/lib/config';
import { ago, compact, pct, DASH } from '@/lib/format';

export const metadata: Metadata = { title: 'Affiliates' };

/** Engagement statuses that count as having worked with a client. */
const WORKED = new Set(['PENDING_CONTENT', 'CONTENT_POSTED']);

const ER_LABEL = 'Avg. engagement / followers (last 12 videos)';

export default async function AffiliatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await pageUser();
  const askName = user.id === OPEN_USER.id;
  const sp = await searchParams;
  const f = parseFilters(sp);
  const where = affiliateWhere(f);
  const [rows, total, clients, campaigns, products, needRefresh] = await Promise.all([
    prisma.affiliate.findMany({
      where,
      orderBy: affiliateOrder(f),
      take: f.take,
      select: {
        id: true, handle: true, displayName: true, avatarUrl: true, followers: true, engagementRate: true, engagementSample: true, avgViews: true,
        canLivestream: true, canVideo: true, isBlacklisted: true, blacklistReason: true, enrichmentStatus: true, lastActivityAt: true, lastRefreshedAt: true,
        _count: { select: { videos: true, engagements: true } },
        engagements: { orderBy: { updatedAt: 'desc' }, select: { status: true, campaign: { select: { name: true, client: { select: { name: true } } } } } },
        videos: { where: { campaignId: { not: null } }, distinct: ['campaignId'], select: { campaign: { select: { client: { select: { name: true } } } } } },
        recruitments: { where: { clientId: { not: null } }, distinct: ['clientId'], select: { client: { select: { name: true } } } },
      },
    }),
    prisma.affiliate.count({ where }),
    prisma.client.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.campaign.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, clientId: true } }),
    prisma.product.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, clientId: true } }),
    prisma.affiliate.count({ where: { isBlacklisted: false, enrichmentStatus: { in: [...NEEDS_LOOKUP] } } }),
  ]);
  const q = (patch: Partial<Filters>) => {
    const s = filtersToQuery({ ...f, ...patch });
    return `/affiliates${s ? `?${s}` : ''}`;
  };
  const sortLink = (key: Filters['sort'], label: string, num = false) => {
    const on = f.sort === key;
    const dir = on ? (f.dir === 'desc' ? 'asc' : 'desc') : key === 'name' ? 'asc' : 'desc';
    return (
      <th className={num ? 'num' : undefined} aria-sort={on ? (f.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
        <Link href={q({ sort: key, dir })} scroll={false}>{label}{on ? (f.dir === 'asc' ? ' ↑' : ' ↓') : ''}</Link>
      </th>
    );
  };
  // Clients a creator has made content for: a tracked video, or a campaign at pending content or posted.
  const workedWith = (a: (typeof rows)[number]) => {
    const names = new Set<string>();
    for (const v of a.videos) if (v.campaign) names.add(v.campaign.client.name);
    for (const e of a.engagements) if (WORKED.has(e.status)) names.add(e.campaign.client.name);
    return [...names].sort((x, y) => x.localeCompare(y));
  };
  // Clients a creator signed up for (form or workbook) but hasn't made content for yet.
  const signedUp = (a: (typeof rows)[number]) => {
    const worked = new Set(workedWith(a));
    return [...new Set(a.recruitments.map((r) => r.client?.name).filter((n): n is string => !!n && !worked.has(n)))].sort((x, y) => x.localeCompare(y));
  };
  const engLine = (a: (typeof rows)[number]) => {
    const e = a.engagements[0];
    if (!e) return null;
    return `${e.campaign.client.name} · ${e.campaign.name}`;
  };

  return (
    <>
      <PageHeader title="Affiliates" sub={`${total.toLocaleString()} ${f.bl === 'only' ? 'blacklisted' : 'creators'}${f.bl === '' ? ' · blacklisted hidden' : ''}`}>
        <div className="seg" role="group" aria-label="View">
          <Link href={q({ view: 'gallery' })} scroll={false} aria-pressed={f.view === 'gallery'}><Icon name="grid" size={14} />Gallery</Link>
          <Link href={q({ view: 'list' })} scroll={false} aria-pressed={f.view === 'list'}><Icon name="list" size={14} />List</Link>
        </div>
        <RefreshNeeded count={needRefresh} lookupsOn={!!config.apifyToken} />
        <Link href="/add" className="btn pri"><Icon name="plus" size={14} />Add affiliate</Link>
      </PageHeader>
      <ScrollKeeper />
      <div className="page">
        {sp.denied ? <div className="notice warn" role="status">That page is for admins. Ask an admin if you need access.</div> : null}
        <FilterBar filters={f} clients={clients} campaigns={campaigns} products={products} />
        {rows.length === 0 ? (
          <div className="card empty">
            <p style={{ margin: '0 0 10px' }}>No creators match these filters.</p>
            <Link className="btn" href="/affiliates">Clear filters</Link>
          </div>
        ) : f.view === 'gallery' ? (
          <div className="grid-cards">
            {rows.map((a) => (
              <div key={a.id} className={`acard${a.isBlacklisted ? ' bl' : ''}`}>
                <div className="row" style={{ gap: 8 }}>
                  <Avatar src={a.avatarUrl} name={a.displayName} handle={a.handle} size={36} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <Link href={`/affiliates/${a.id}`} className="acard-link ellipsis" title={`@${a.handle}`} style={{ display: 'block', fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>@{a.handle}</Link>
                    <div className="ellipsis muted small">{a.displayName || DASH}</div>
                  </div>
                </div>
                {a.isBlacklisted ? <div className="bl-banner"><Icon name="ban" size={13} /><span className="ellipsis">Blacklisted: {a.blacklistReason}</span></div> : null}
                <div className="row" style={{ gap: 0 }}>
                  <div className="grow"><div className="lbl">Followers</div><div className="kpi-sm">{compact(a.followers)}</div></div>
                  <div className="grow" title={ER_LABEL}><div className="lbl">Eng. rate</div><div className="kpi-sm">{pct(a.engagementRate)}</div></div>
                </div>
                <div className="row" style={{ gap: 5 }}>
                  <CapabilitySelect id={a.id} handle={a.handle} live={a.canLivestream} video={a.canVideo} />
                  <TileBlacklist id={a.id} handle={a.handle} isBlacklisted={a.isBlacklisted} askName={askName} />
                </div>
                {a.enrichmentStatus !== 'OK' ? <div><DataPill status={a.enrichmentStatus} /></div> : null}
                <div className="acard-clients">
                  <span className="lbl">Clients</span>
                  {workedWith(a).length || signedUp(a).length ? (
                    <span className="row wrap" style={{ gap: 4 }}>
                      {workedWith(a).map((n) => <span key={n} className="client-chip" title={`Made content for ${n}`}>{n}</span>)}
                      {signedUp(a).map((n) => <span key={n} className="client-chip signed" title={`Signed up for ${n}, no content yet`}>{n}</span>)}
                    </span>
                  ) : (
                    <span className="muted small">None yet</span>
                  )}
                </div>
                <div className="acard-foot">
                  {a.engagements[0] ? (
                    <><StatusPill status={a.engagements[0].status} /><span className="ellipsis grow" title={engLine(a) ?? undefined}>{engLine(a)}</span></>
                  ) : (
                    <span>No campaigns yet</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card table-wrap">
            <table className="t">
              <thead>
                <tr>
                  {sortLink('name', 'Creator')}
                  {sortLink('followers', 'Followers', true)}
                  {sortLink('engagement', 'Eng. rate', true)}
                  <th className="num hide-sm">Avg. views</th>
                  <th>Capability</th>
                  <th>Latest client work</th>
                  <th className="num">Videos</th>
                  {sortLink('recent', 'Last activity')}
                  <th>Data</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className={a.isBlacklisted ? 'row-bad' : undefined}>
                    <td className="sticky-col">
                      <Link href={`/affiliates/${a.id}`} className="name-cell">
                        <Avatar src={a.avatarUrl} name={a.displayName} handle={a.handle} size={30} />
                        <span style={{ minWidth: 0 }}>
                          <span className="ellipsis" style={{ display: 'block', maxWidth: 200 }}>@{a.handle}</span>
                          <small className="ellipsis" style={{ maxWidth: 200 }}>{a.isBlacklisted ? <span style={{ color: 'var(--bad)', fontWeight: 600 }}>Blacklisted</span> : a.displayName || DASH}</small>
                        </span>
                      </Link>
                    </td>
                    <td className="num">{compact(a.followers)}</td>
                    <td className="num" title={a.engagementSample ? `Last ${a.engagementSample} videos` : undefined}>{pct(a.engagementRate)}</td>
                    <td className="num hide-sm">{compact(a.avgViews)}</td>
                    <td><Caps live={a.canLivestream} video={a.canVideo} /></td>
                    <td>{a.engagements[0] ? <span className="row"><StatusPill status={a.engagements[0].status} /><span className="ellipsis" style={{ maxWidth: 200 }} title={engLine(a) ?? undefined}>{engLine(a)}</span></span> : a.recruitments.length ? <span className="row"><span className="pill t-neutral">Signed up</span><span className="ellipsis" style={{ maxWidth: 200 }}>{a.recruitments.map((r) => r.client?.name).filter(Boolean).join(', ')}</span></span> : <span className="muted">{DASH}</span>}</td>
                    <td className="num">{a._count.videos}</td>
                    <td>{a.lastActivityAt ? ago(a.lastActivityAt) : DASH}</td>
                    <td><DataPill status={a.enrichmentStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length < total ? (
          <div style={{ textAlign: 'center' }}>
            <Link className="btn" href={q({ take: f.take + 48 })} scroll={false}>Show more ({(total - rows.length).toLocaleString()} left)</Link>
          </div>
        ) : null}
        <p className="help" style={{ margin: 0 }}>Engagement rate: {ER_LABEL.toLowerCase()}, pinned videos left out. {DASH} means there was not enough data.</p>
      </div>
    </>
  );
}
