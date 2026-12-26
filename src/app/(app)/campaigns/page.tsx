import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { date, DASH } from '@/lib/format';
import { NewCampaign } from '../clients/ClientForms';

export const metadata: Metadata = { title: 'Campaigns' };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageUser();
  const sp = await searchParams;
  const clientId = typeof sp.client === 'string' ? sp.client : '';
  const [clients, campaigns] = await Promise.all([
    prisma.client.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, _count: { select: { campaigns: true } } } }),
    prisma.campaign.findMany({
      where: clientId ? { clientId } : undefined,
      orderBy: [{ startDate: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }],
      include: { client: { select: { id: true, name: true } }, _count: { select: { engagements: true, videos: true } }, engagements: { select: { status: true } } },
    }),
  ]);
  const picked = clients.find((c) => c.id === clientId);
  const total = clients.reduce((n, c) => n + c._count.campaigns, 0);
  return (
    <>
      <PageHeader title="Campaigns" sub={picked ? `${campaigns.length} for ${picked.name}` : `${campaigns.length} across ${clients.length} client${clients.length === 1 ? '' : 's'}`}>
        <NewCampaign clientId={picked?.id} clientName={picked?.name} clients={clients} primary />
      </PageHeader>
      <div className="page">
        {clients.length ? (
          <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Client">
            <Link href="/campaigns" className="chip" aria-pressed={!clientId}>All clients ({total})</Link>
            {clients.map((c) => (
              <Link key={c.id} href={`/campaigns?client=${c.id}`} className="chip" aria-pressed={c.id === clientId}>{c.name} ({c._count.campaigns})</Link>
            ))}
          </div>
        ) : null}
        <section className="card table-wrap">
          <table className="t">
            <thead>
              <tr><th>Campaign</th><th>Client</th><th>Dates</th><th className="num">Creators</th><th className="num">Pending</th><th className="num">Posted</th><th className="num">Videos</th></tr>
            </thead>
            <tbody>
              {campaigns.length ? campaigns.map((k) => {
                const posted = k.engagements.filter((e) => e.status === 'CONTENT_POSTED').length;
                const pending = k.engagements.filter((e) => e.status === 'PENDING_CONTENT' || e.status === 'ARRANGE_DELIVERY' || e.status === 'CONTACTED').length;
                return (
                  <tr key={k.id}>
                    <td><Link href={`/campaigns/${k.id}`} style={{ fontWeight: 600 }}>{k.name}</Link></td>
                    <td><Link href={`/campaigns?client=${k.client.id}`}>{k.client.name}</Link></td>
                    <td>{k.startDate ? `${date(k.startDate)}${k.endDate ? ` to ${date(k.endDate)}` : ''}` : DASH}</td>
                    <td className="num">{k._count.engagements}</td>
                    <td className="num">{pending}</td>
                    <td className="num">{posted}</td>
                    <td className="num">{k._count.videos}</td>
                  </tr>
                );
              }) : (
                <tr><td colSpan={7} className="muted">{clients.length ? 'No campaigns yet. Create one above.' : 'Add a client first, on the Clients page.'}</td></tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
