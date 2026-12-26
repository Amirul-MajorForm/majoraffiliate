import { coverSrc } from '@/lib/covers';
import { RefreshStats } from '@/components/RefreshStats';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { Avatar } from '@/components/Avatar';
import { avatarSrc } from '@/lib/avatar-src';
import { Icon } from '@/components/Icon';
import { ClientSend } from '@/components/ClientReview';
import { ApprovalPill } from '@/components/Pill';
import { VideoGrid, type VideoItem } from '@/components/VideoGrid';
import { fileStatus } from '@/lib/video-file-status';
import { compact, date, latest, pct, STATUS_LABEL, DASH } from '@/lib/format';
import { EngagementRowActions } from '../../affiliates/[id]/ProfileClient';
import { CampaignTools, RowVideoLinks } from './CampaignTools';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const c = await prisma.campaign.findUnique({ where: { id }, select: { name: true } });
  return { title: c?.name ?? 'Campaign' };
}

export default async function CampaignPage({ params, searchParams }: Props) {
  await pageUser();
  const { id } = await params;
  const sp = await searchParams;
  const c = await prisma.campaign.findUnique({
    where: { id },
    include: {
      client: true,
      products: { include: { product: true } },
      engagements: {
        orderBy: [{ updatedAt: 'desc' }],
        include: { affiliate: { select: { id: true, handle: true, displayName: true, avatarUrl: true, followers: true, engagementRate: true, isBlacklisted: true, blacklistReason: true } }, products: { include: { product: true } }, _count: { select: { videos: true } } },
      },
      videos: { orderBy: [{ postedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], include: { affiliate: { select: { handle: true } } } },
    },
  });
  if (!c) notFound();
  const status = sp.status && sp.status in STATUS_LABEL ? sp.status : '';
  const product = sp.product ?? '';
  const counts = Object.fromEntries(Object.keys(STATUS_LABEL).map((k) => [k, c.engagements.filter((e) => e.status === k).length]));
  const rows = c.engagements.filter((e) => (!status || e.status === status) && (!product || e.products.some((p) => p.productId === product)));
  const shownAffiliates = new Set(rows.map((e) => e.affiliateId));
  const videos: VideoItem[] = c.videos
    .filter((v) => (!status && !product) || (v.affiliateId && shownAffiliates.has(v.affiliateId)))
    .map((v) => ({
      id: v.id, videoId: v.videoId, url: v.url, canonicalUrl: v.canonicalUrl, coverUrl: coverSrc(v), caption: v.caption, postedAt: v.postedAt?.toISOString() ?? null,
      views: v.views?.toString() ?? null, likes: v.likes, comments: v.comments, shares: v.shares, state: v.state, error: v.error,
      context: v.affiliate ? `@${v.affiliate.handle}` : v.authorHandle ? `@${v.authorHandle} (not in directory)` : null, authorHandle: v.affiliate?.handle ?? v.authorHandle, tracked: true,
      file: fileStatus(v), fileError: v.fileKey ? null : v.fileError, campaignId: v.campaignId,
    }));
  const link = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(status ? { status } : {}), ...(product ? { product } : {}), ...patch });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    const s = p.toString();
    return `/campaigns/${c.id}${s ? `?${s}` : ''}`;
  };
  const totalViews = c.videos.reduce((s, v) => s + Number(v.views ?? 0), 0);

  return (
    <>
      <PageHeader title={c.name} crumbs={<><Link href="/campaigns">Campaigns</Link> / <Link href={`/clients/${c.clientId}`}>{c.client.name}</Link></>} sub={`${c.startDate ? `${date(c.startDate)}${c.endDate ? ` to ${date(c.endDate)}` : ''} · ` : ''}${c.engagements.length} creators · ${c.videos.length} videos`}>
        <RefreshStats campaignId={c.id} statsAt={latest(c.videos)} />
        <Link className="btn" href={`/affiliates?campaign=${c.id}&view=list&bl=include`}>Open in directory</Link>
      </PageHeader>
      <div className="page">
        <div className="tiles">
          <Link href={link({ status: '' })} className="tile" aria-pressed={!status} scroll={false}><div className="lbl">All creators</div><div className="kpi">{c.engagements.length}</div></Link>
          {Object.entries(STATUS_LABEL).filter(([k]) => counts[k] || k === 'CONTENT_POSTED' || k === 'PENDING_CONTENT' || k === 'ARRANGE_DELIVERY').map(([k, l]) => (
            <Link key={k} href={link({ status: status === k ? '' : k })} className="tile" aria-pressed={status === k} scroll={false}><div className="lbl">{l}</div><div className="kpi">{counts[k]}</div></Link>
          ))}
          <div className="tile"><div className="lbl">Video views</div><div className="kpi">{compact(totalViews)}</div><div className="xs muted">Where TikTok shared the count</div></div>
        </div>

        <CampaignTools campaignId={c.id} products={c.products.map((p) => ({ id: p.productId, name: p.product.name }))} />

        {c.products.length ? (
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="lbl">Product</span>
            <Link className="chip" href={link({ product: '' })} aria-pressed={!product} scroll={false}>All</Link>
            {c.products.map((p) => <Link key={p.productId} className="chip" href={link({ product: product === p.productId ? '' : p.productId })} aria-pressed={product === p.productId} scroll={false}>{p.product.name}</Link>)}
          </div>
        ) : null}

        <section className="card table-wrap">
          <table className="t">
            <thead><tr><th className="sticky-col">Creator</th><th className="num">Followers</th><th className="num">Eng. rate</th><th>Products</th><th>Approval</th><th>Client</th><th className="num">Videos</th><th>Notes</th><th>Status</th></tr></thead>
            <tbody>
              {rows.length ? rows.map((e) => (
                <tr key={e.id} className={e.affiliate.isBlacklisted ? 'row-bad' : undefined}>
                  <td className="sticky-col">
                    <Link href={`/affiliates/${e.affiliate.id}?tab=work`} className="name-cell">
                      <Avatar src={avatarSrc(e.affiliate)} name={e.affiliate.displayName} handle={e.affiliate.handle} size={28} />
                      <span><span className="ellipsis" style={{ display: 'block', maxWidth: 180 }}>@{e.affiliate.handle}</span>{e.affiliate.isBlacklisted ? <small style={{ color: 'var(--bad)', fontWeight: 600 }}><Icon name="ban" size={10} /> Blacklisted</small> : <small className="ellipsis" style={{ maxWidth: 180 }}>{e.affiliate.displayName || DASH}</small>}</span>
                    </Link>
                  </td>
                  <td className="num">{compact(e.affiliate.followers)}</td>
                  <td className="num">{pct(e.affiliate.engagementRate)}</td>
                  <td className="wrapcell">{e.products.map((p) => p.product.name).join(', ') || DASH}</td>
                  <td>{e.approval ? <ApprovalPill approval={e.approval} /> : DASH}</td>
                  <td><ClientSend id={e.id} e={{ clientSharedAt: e.clientSharedAt, clientDecision: e.clientDecision, clientNote: e.clientNote }} /></td>
                  <td className="num">
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {e._count.videos}
                      <RowVideoLinks campaignId={c.id} affiliateId={e.affiliate.id} handle={e.affiliate.handle} blacklisted={e.affiliate.isBlacklisted ? { reason: e.affiliate.blacklistReason } : null} />
                    </span>
                  </td>
                  <td className="wrapcell small" title={e.notes ?? undefined}>{e.notes ? (e.notes.length > 80 ? `${e.notes.slice(0, 80)}…` : e.notes) : DASH}</td>
                  <td><EngagementRowActions key={e.status} id={e.id} status={e.status} /></td>
                </tr>
              )) : <tr><td colSpan={9} className="muted">{c.engagements.length ? 'No creators match this filter.' : 'No creators on this campaign yet. Add one above.'}</td></tr>}
            </tbody>
          </table>
        </section>

        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ fontSize: 14 }}>Videos{status || product ? ' for the creators shown' : ''} ({videos.length})</h3>
          <VideoGrid items={videos} empty="No videos tracked for this campaign yet." canManage />
        </section>
      </div>
    </>
  );
}
