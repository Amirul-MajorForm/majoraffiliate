import { coverSrc } from '@/lib/covers';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { OPEN_USER, hidePersonalWhenOpen } from '@/lib/auth';
import { whatsappLink } from '@/lib/whatsapp';
import { PageHeader } from '@/components/Shell';
import { Avatar } from '@/components/Avatar';
import { avatarSrc } from '@/lib/avatar-src';
import { Caps } from '@/components/Caps';
import { Icon } from '@/components/Icon';
import { ApprovalPill, DataPill, StatusPill } from '@/components/Pill';
import { VideoGrid, type VideoItem } from '@/components/VideoGrid';
import { fileStatus } from '@/lib/video-file-status';
import { ago, compact, date, dateTime, pct, DASH, money } from '@/lib/format';
import { profileUrl } from '@/lib/tiktok';
import { ProfileActions, BlacklistBox, EditProfile, AddWork, ContactsPanel, EngagementRowActions } from './ProfileClient';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const a = await prisma.affiliate.findUnique({ where: { id }, select: { handle: true } });
  return { title: a ? `@${a.handle}` : 'Affiliate' };
}

const TABS = [
  ['overview', 'Overview'],
  ['feed', 'Public feed'],
  ['work', 'Client work'],
  ['notes', 'Notes & history'],
] as const;

export default async function ProfilePage({ params, searchParams }: Props) {
  const user = await pageUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? (sp.tab as string) : 'overview';
  const a = await prisma.affiliate.findUnique({
    where: { id },
    include: {
      handles: { orderBy: { lastSeenAt: 'desc' } },
      posts: { orderBy: [{ isPinned: 'desc' }, { postedAt: 'desc' }], take: 36 },
      engagements: {
        orderBy: { updatedAt: 'desc' },
        include: { campaign: { include: { client: true } }, products: { include: { product: true } }, _count: { select: { videos: true } } },
      },
      videos: { orderBy: [{ postedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], include: { campaign: { include: { client: true } } } },
      recruitments: { orderBy: { submittedAt: { sort: 'desc', nulls: 'last' } }, include: { client: true } },
      blacklist: { orderBy: { createdAt: 'desc' } },
      snapshots: { orderBy: { capturedAt: 'desc' }, take: 8 },
      jobs: { orderBy: { createdAt: 'desc' }, take: 1 },
      _count: { select: { contacts: true } },
    },
  });
  if (!a) notFound();
  // WhatsApp chat button in the header: the newest saved number (shown unless personal details are locked).
  const contactsLocked = user.role !== 'ADMIN' || (user.id === OPEN_USER.id && hidePersonalWhenOpen());
  const waNumber = contactsLocked
    ? null
    : (await prisma.restrictedContact.findFirst({ where: { affiliateId: a.id, whatsapp: { not: null } }, orderBy: { createdAt: 'desc' }, select: { whatsapp: true } }))?.whatsapp ?? null;
  const waHref = whatsappLink(waNumber);
  const campaigns = await prisma.campaign.findMany({ orderBy: [{ client: { name: 'asc' } }, { name: 'asc' }], select: { id: true, name: true, client: { select: { name: true } } } });

  const tracked: VideoItem[] = a.videos.map((v) => ({
    id: v.id, videoId: v.videoId, url: v.url, canonicalUrl: v.canonicalUrl, coverUrl: coverSrc(v), caption: v.caption, postedAt: v.postedAt?.toISOString() ?? null,
    views: v.views?.toString() ?? null, likes: v.likes, comments: v.comments, shares: v.shares, state: v.state, error: v.error,
    context: v.campaign ? `${v.campaign.client.name} · ${v.campaign.name}` : 'No campaign', authorHandle: v.authorHandle ?? a.handle, tracked: true,
    file: fileStatus(v), fileError: v.fileKey ? null : v.fileError, campaignId: v.campaignId,
  }));
  const feed: VideoItem[] = a.posts.map((p) => ({
    id: p.id, videoId: p.videoId, url: p.url, canonicalUrl: p.url, coverUrl: p.coverUrl, caption: p.caption, postedAt: p.postedAt?.toISOString() ?? null,
    views: p.views?.toString() ?? null, likes: p.likes, comments: p.comments, shares: p.shares, isPinned: p.isPinned, isAd: p.isAd, authorHandle: a.handle,
  }));
  const pastHandles = a.handles.filter((h) => h.handle !== a.handle);
  const job = a.jobs[0];
  const jobActive = job && (job.status === 'QUEUED' || job.status === 'RUNNING');
  const counts: Record<string, number> = { feed: a.posts.length, work: a.engagements.length + a.recruitments.length };

  return (
    <>
      <PageHeader title={`@${a.handle}`} crumbs={<><Link href="/affiliates">Affiliates</Link> / Profile</>}>
        <ProfileActions id={a.id} handle={a.handle} jobActive={!!jobActive} />
      </PageHeader>
      <div className="page">
        {a.isBlacklisted ? (
          <div className="card pad edge-bad row wrap" style={{ gap: 10 }}>
            <Icon name="ban" size={18} />
            <div className="grow">
              <div style={{ fontWeight: 700, color: 'var(--bad)' }}>Blacklisted</div>
              <div className="small">{a.blacklistReason}</div>
              <div className="xs muted">By {a.blacklistedBy} on {date(a.blacklistedAt)}. Hidden from the directory unless someone turns on Show blacklisted.</div>
            </div>
          </div>
        ) : null}
        <div className="card pad row wrap" style={{ gap: 16, alignItems: 'flex-start' }}>
          <Avatar src={avatarSrc(a)} name={a.displayName} handle={a.handle} size={72} />
          <div className="grow" style={{ minWidth: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="row wrap">
              <h2 style={{ fontSize: 20 }}>{a.displayName || `@${a.handle}`}</h2>
              <DataPill status={a.enrichmentStatus} />
            </div>
            <div className="row wrap small muted" style={{ gap: 10 }}>
              <a href={profileUrl(a.handle)} target="_blank" rel="noopener noreferrer" className="row" style={{ gap: 4 }}>@{a.handle} <Icon name="external" size={12} /></a>
              {pastHandles.length ? <span>Previously {pastHandles.map((h) => `@${h.handle}`).join(', ')}</span> : null}
              {a.tiktokId ? <span>TikTok ID {a.tiktokId}</span> : <span>TikTok ID not known yet</span>}
            </div>
            {a.bio ? <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>{a.bio}</p> : null}
            <div className="row wrap" style={{ gap: 6 }}>
              <Caps live={a.canLivestream} video={a.canVideo} />
              {waHref ? (
                <a className="btn sm wa-btn" href={waHref} target="_blank" rel="noopener noreferrer" title={`Chat on WhatsApp: ${waNumber}`}>
                  <Icon name="chat" size={13} />Chat on WhatsApp
                </a>
              ) : null}
            </div>
          </div>
          <div className="small muted src-meta">
            <div>Source: {a.lastRefreshedAt ? 'TikTok via Apify' : a.source === 'import' ? 'Workbook import' : a.source === 'form' ? 'Sign-up form' : a.source === 'seed' ? 'Demo data' : 'Added by hand'}</div>
            <div>Updated {ago(a.lastRefreshedAt)}</div>
            {a.nextRefreshAt ? <div>Next refresh {date(a.nextRefreshAt)}</div> : null}
            {jobActive ? <div style={{ color: 'var(--info)' }}>Refresh in progress</div> : null}
            {a.lastRefreshError ? <div style={{ color: 'var(--bad)' }} title={a.lastRefreshError}>Last refresh failed</div> : null}
          </div>
        </div>

        <div className="kv card" style={{ borderRadius: 'var(--r-tile)' }}>
          <div><div className="lbl">Followers</div><div className="kpi">{compact(a.followers)}</div></div>
          <div title="Avg. engagement / followers"><div className="lbl">Eng. rate</div><div className="kpi">{pct(a.engagementRate)}</div><div className="xs muted">{a.engagementSample ? `Last ${a.engagementSample} videos` : 'Not enough data'}</div></div>
          <div><div className="lbl">Avg. views</div><div className="kpi">{compact(a.avgViews)}</div></div>
          <div><div className="lbl">Total likes</div><div className="kpi">{compact(a.likesTotal)}</div></div>
          <div><div className="lbl">Talent fee</div><div className="kpi">{money(a.talentFee)}</div></div>
          <div><div className="lbl">GMV</div><div className="kpi">{money(a.gmv)}</div></div>
          <div><div className="lbl">Client work</div><div className="kpi">{a.engagements.length}</div><div className="xs muted">{a.videos.length} tracked videos</div></div>
        </div>

        <nav className="tabs" role="tablist" aria-label="Profile sections">
          {TABS.map(([k, l]) => (
            <Link key={k} href={`/affiliates/${a.id}${k === 'overview' ? '' : `?tab=${k}`}`} role="tab" aria-selected={tab === k} scroll={false}>
              {l}{counts[k] != null ? <span>{counts[k]}</span> : null}
            </Link>
          ))}
        </nav>

        {tab === 'overview' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
            {user.role === 'ADMIN' && a._count.contacts ? <ContactsPanel id={a.id} count={a._count.contacts} locked={contactsLocked} /> : null}
            <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="row"><h3 style={{ fontSize: 14 }} className="grow">Tracked client videos</h3><Link href={`/affiliates/${a.id}?tab=work`} className="small">All client work</Link></div>
              <VideoGrid items={tracked.slice(0, 6)} empty="No client videos tracked yet. Add links from the Client work tab." canManage />
            </section>
            <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={{ fontSize: 14 }}>Campaigns</h3>
              {a.engagements.length ? (
                <ul className="timeline">
                  {a.engagements.slice(0, 6).map((e) => (
                    <li key={e.id}>
                      <span className="dot" style={{ background: 'var(--accent)' }} />
                      <div className="grow">
                        <Link href={`/campaigns/${e.campaignId}`} style={{ fontWeight: 600 }}>{e.campaign.name}</Link>
                        <div className="xs muted">{e.campaign.client.name} · {e._count.videos} videos</div>
                      </div>
                      <StatusPill status={e.status} />
                    </li>
                  ))}
                </ul>
              ) : <div className="muted small">Not on any campaign yet.</div>}
              <h3 style={{ fontSize: 14, marginTop: 6 }}>Recruitment</h3>
              {a.recruitments.length ? (
                <ul className="timeline">
                  {a.recruitments.map((r) => (
                    <li key={r.id}>
                      <span className="dot" style={{ background: 'var(--text-faint)' }} />
                      <div className="grow"><div style={{ fontWeight: 600 }}>{r.drive}</div><div className="xs muted">{r.client?.name ?? DASH} · {date(r.submittedAt)}{r.reason ? ` · ${r.reason}` : ''}</div></div>
                      <ApprovalPill approval={r.approval} />
                    </li>
                  ))}
                </ul>
              ) : <div className="muted small">No recruitment form answers.</div>}
              <p className="help" style={{ margin: 0 }}>Not approved is a recruitment decision for that drive. It is separate from the blacklist.</p>
            </section>
          </div>
        ) : null}

        {tab === 'feed' ? (
          <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="row wrap">
              <h3 style={{ fontSize: 14 }} className="grow">Recent public posts</h3>
              <span className="small muted">From TikTok, {a.lastRefreshedAt ? `updated ${ago(a.lastRefreshedAt)}` : 'not fetched yet'}. Pinned and ad posts are marked.</span>
            </div>
            <VideoGrid items={feed} empty={a.lastRefreshedAt ? 'No public posts came back from TikTok.' : 'No public posts yet. Refresh the profile to load them.'} />
          </section>
        ) : null}

        {tab === 'work' ? (
          <>
            <AddWork affiliateId={a.id} handle={a.handle} isBlacklisted={a.isBlacklisted} blacklistReason={a.blacklistReason} campaigns={campaigns.map((c) => ({ id: c.id, label: `${c.client.name} · ${c.name}` }))} />
            <section className="card table-wrap">
              <table className="t">
                <thead><tr><th>Campaign</th><th>Client</th><th>Products</th><th>Status</th><th>Approval</th><th className="num">Videos</th><th>Updated</th><th></th></tr></thead>
                <tbody>
                  {a.engagements.length ? a.engagements.map((e) => (
                    <tr key={e.id}>
                      <td><Link href={`/campaigns/${e.campaignId}`} style={{ fontWeight: 600 }}>{e.campaign.name}</Link>{e.blacklistOverrideReason ? <div className="xs" style={{ color: 'var(--bad)' }}>Added despite blacklist: {e.blacklistOverrideReason}</div> : null}</td>
                      <td>{e.campaign.client.name}</td>
                      <td className="wrapcell">{e.products.map((p) => p.product.name).join(', ') || DASH}</td>
                      <td><StatusPill status={e.status} /></td>
                      <td><ApprovalPill approval={e.approval} />{!e.approval ? DASH : null}</td>
                      <td className="num">{e._count.videos}</td>
                      <td>{date(e.updatedAt)}</td>
                      <td><EngagementRowActions id={e.id} status={e.status} /></td>
                    </tr>
                  )) : <tr><td colSpan={8} className="muted">No campaigns yet.</td></tr>}
                </tbody>
              </table>
            </section>
            <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={{ fontSize: 14 }}>Tracked videos ({tracked.length})</h3>
              <VideoGrid items={tracked} empty="No client videos tracked yet." canManage />
            </section>
          </>
        ) : null}

        {tab === 'notes' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
            <EditProfile id={a.id} displayName={a.displayName} canLivestream={a.canLivestream} canVideo={a.canVideo} talentFee={a.talentFee} gmv={a.gmv} notes={a.notes} manualFields={a.manualFields} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <BlacklistBox id={a.id} handle={a.handle} isBlacklisted={a.isBlacklisted} askName={user.id === OPEN_USER.id} />
              <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h3 style={{ fontSize: 14 }}>Blacklist history</h3>
                {a.blacklist.length ? (
                  <ul className="timeline">
                    {a.blacklist.map((b) => (
                      <li key={b.id}>
                        <span className="dot" style={{ background: b.action === 'ADD' ? 'var(--bad)' : 'var(--good)' }} />
                        <div><div style={{ fontWeight: 600 }}>{b.action === 'ADD' ? 'Blacklisted' : 'Removed from blacklist'}</div><div className="small">{b.reason}</div><div className="xs muted">{b.userName} · {dateTime(b.createdAt)}</div></div>
                      </li>
                    ))}
                  </ul>
                ) : <div className="muted small">Never blacklisted.</div>}
              </section>
              <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 style={{ fontSize: 14 }}>Follower history</h3>
                {a.snapshots.length ? (
                  <table className="t"><thead><tr><th>Date</th><th className="num">Followers</th><th className="num">Eng. rate</th></tr></thead>
                    <tbody>{a.snapshots.map((s) => <tr key={s.id}><td>{date(s.capturedAt)}</td><td className="num">{compact(s.followers)}</td><td className="num">{pct(s.engagementRate)}</td></tr>)}</tbody></table>
                ) : <div className="muted small">No refreshes yet.</div>}
              </section>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
