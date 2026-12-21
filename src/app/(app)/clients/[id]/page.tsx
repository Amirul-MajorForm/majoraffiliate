import { coverSrc } from '@/lib/covers';
import { RefreshStats } from '@/components/RefreshStats';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { VideoGrid, type VideoItem } from '@/components/VideoGrid';
import { fileStatus } from '@/lib/video-file-status';
import { compact, latest, pct } from '@/lib/format';
import { NewCampaign } from '../ClientForms';
import { ClientShare } from '../ClientShare';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const c = await prisma.client.findUnique({ where: { id }, select: { name: true } });
  return { title: c?.name ?? 'Client' };
}

/** Every video made for one client, across its campaigns, with a campaign filter. */
export default async function ClientPage({ params, searchParams }: Props) {
  await pageUser();
  const { id } = await params;
  const sp = await searchParams;
  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      campaigns: {
        orderBy: [{ startDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        select: { id: true, name: true, _count: { select: { videos: true, engagements: true } } },
      },
    },
  });
  if (!client) notFound();
  const campaignIds = client.campaigns.map((k) => k.id);
  const picked = client.campaigns.find((k) => k.id === sp.campaign);
  const all = await prisma.trackedVideo.findMany({
    where: { campaignId: { in: campaignIds } },
    orderBy: [{ postedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    include: { affiliate: { select: { handle: true } }, campaign: { select: { id: true, name: true } } },
  });
  const shown = picked ? all.filter((v) => v.campaignId === picked.id) : all;
  const videos: VideoItem[] = shown.map((v) => {
    const who = v.affiliate ? `@${v.affiliate.handle}` : v.authorHandle ? `@${v.authorHandle}` : null;
    return {
      id: v.id, videoId: v.videoId, url: v.url, canonicalUrl: v.canonicalUrl, coverUrl: coverSrc(v), caption: v.caption, postedAt: v.postedAt?.toISOString() ?? null,
      views: v.views?.toString() ?? null, likes: v.likes, comments: v.comments, shares: v.shares, state: v.state, error: v.error,
      context: [who, v.campaign?.name].filter(Boolean).join(' · ') || null, authorHandle: v.affiliate?.handle ?? v.authorHandle, tracked: true,
      file: fileStatus(v), fileError: v.fileKey ? null : v.fileError, campaignId: v.campaignId,
    };
  });
  const views = shown.reduce((s, v) => s + Number(v.views ?? 0), 0);
  const likes = shown.reduce((s, v) => s + (v.likes ?? 0), 0);
  const shares = shown.reduce((s, v) => s + (v.shares ?? 0), 0);
  const comments = shown.reduce((s, v) => s + (v.comments ?? 0), 0);
  // Engagement rate by views, over videos TikTok gave full counts for: (likes + comments + shares) / views.
  const counted = shown.filter((v) => v.views != null && Number(v.views) > 0 && v.likes != null && v.comments != null && v.shares != null);
  const countedViews = counted.reduce((s, v) => s + Number(v.views), 0);
  const er = countedViews ? counted.reduce((s, v) => s + v.likes! + v.comments! + v.shares!, 0) / countedViews * 100 : null;
  const signedUp = picked ? 0 : (await prisma.recruitmentRecord.findMany({ where: { clientId: client.id }, distinct: ['affiliateId'], select: { affiliateId: true } })).length;
  const creators = new Set(shown.map((v) => v.affiliateId ?? v.authorHandle).filter(Boolean)).size;
  const posted = shown.filter((v) => v.state === 'OK').length;

  return (
    <>
      <PageHeader
        title={client.name}
        crumbs={<Link href="/clients">Clients</Link>}
        sub={`${client.campaigns.length} campaign${client.campaigns.length === 1 ? '' : 's'} · ${all.length} video${all.length === 1 ? '' : 's'}`}
      >
        <RefreshStats clientId={client.id} statsAt={latest(all)} />
        <Link className="btn" href={`/affiliates?client=${client.id}&view=list`}>Creators</Link>
        <ClientShare clientId={client.id} clientName={client.name} />
        <NewCampaign clientId={client.id} clientName={client.name} />
      </PageHeader>
      <div className="page">
        <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Campaign">
          <Link href={`/clients/${client.id}`} className="chip" aria-pressed={!picked} scroll={false}>All campaigns ({all.length})</Link>
          {client.campaigns.map((k) => (
            <Link key={k.id} href={`/clients/${client.id}?campaign=${k.id}`} className="chip" aria-pressed={picked?.id === k.id} scroll={false}>{k.name} ({k._count.videos})</Link>
          ))}
        </div>
        <div className="tiles">
          <div className="tile"><div className="lbl">Videos</div><div className="kpi">{shown.length}</div><div className="xs muted">{posted} live on TikTok</div></div>
          <div className="tile"><div className="lbl">Creators</div><div className="kpi">{creators}</div>{signedUp ? <Link className="xs" href={`/affiliates?client=${client.id}`}>{signedUp} signed up</Link> : <div className="xs muted">With videos</div>}</div>
          <div className="tile"><div className="lbl">Video views</div><div className="kpi">{compact(views)}</div><div className="xs muted">Where TikTok shared the count</div></div>
          <div className="tile"><div className="lbl">Likes</div><div className="kpi">{compact(likes)}</div><div className="xs muted">{compact(comments)} comments</div></div>
          <div className="tile"><div className="lbl">Shares</div><div className="kpi">{compact(shares)}</div></div>
          <div className="tile" title="Likes, comments and shares divided by views, across videos with full stats"><div className="lbl">Eng. rate</div><div className="kpi">{pct(er)}</div><div className="xs muted">{counted.length ? `By views · ${counted.length} video${counted.length === 1 ? '' : 's'}` : 'No stats yet'}</div></div>
        </div>
        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row wrap">
            <h3 className="grow" style={{ fontSize: 14 }}>{picked ? picked.name : 'All campaigns'} ({videos.length})</h3>
            {picked ? <Link className="btn sm" href={`/campaigns/${picked.id}`}>Open campaign</Link> : null}
          </div>
          <VideoGrid items={videos} empty={picked ? 'No videos tracked for this campaign yet.' : 'No videos tracked for this client yet.'} canManage />
        </section>
      </div>
    </>
  );
}
