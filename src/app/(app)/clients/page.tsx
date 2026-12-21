import { Icon } from '@/components/Icon';
import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { date, DASH } from '@/lib/format';
import { NewClient, NewCampaign } from './ClientForms';

export const metadata: Metadata = { title: 'Clients' };

export default async function ClientsPage() {
  await pageUser();
  const clients = await prisma.client.findMany({
    orderBy: { name: 'asc' },
    include: {
      campaigns: {
        orderBy: [{ startDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        select: { id: true, name: true, startDate: true, _count: { select: { videos: true } }, engagements: { select: { affiliateId: true, status: true } } },
      },
      recruitments: { select: { affiliateId: true } },
      _count: { select: { products: true } },
    },
  });
  return (
    <>
      <PageHeader title="Clients" sub={`${clients.length} client${clients.length === 1 ? '' : 's'}`}>
        <a className="btn" href="/c/demo" target="_blank" rel="noopener noreferrer" title="A made-up brand to show in pitches"><Icon name="external" size={14} />Demo client view</a>
        <NewClient />
      </PageHeader>
      <div className="page">
        <section className="card table-wrap">
          <table className="t">
            <thead>
              <tr><th>Client</th><th className="num">Campaigns</th><th>Latest campaign</th><th className="num">Creators</th><th className="num" title="Signed up through the form or workbook">Signed up</th><th className="num">Content posted</th><th className="num">Videos</th><th className="num">Products</th><th></th></tr>
            </thead>
            <tbody>
              {clients.length ? clients.map((c) => {
                const signedUp = new Set(c.recruitments.map((r) => r.affiliateId));
                const creators = new Set([...c.campaigns.flatMap((k) => k.engagements.map((e) => e.affiliateId)), ...signedUp]);
                const posted = new Set(c.campaigns.flatMap((k) => k.engagements.filter((e) => e.status === 'CONTENT_POSTED').map((e) => e.affiliateId)));
                const videos = c.campaigns.reduce((n, k) => n + k._count.videos, 0);
                const latest = c.campaigns[0];
                return (
                  <tr key={c.id} id={`client-${c.id}`}>
                    <td><Link href={`/clients/${c.id}`} style={{ fontWeight: 600 }}>{c.name}</Link></td>
                    <td className="num">{c.campaigns.length}</td>
                    <td>{latest ? <><Link href={`/campaigns/${latest.id}`}>{latest.name}</Link>{latest.startDate ? <span className="muted small"> · {date(latest.startDate)}</span> : null}</> : DASH}</td>
                    <td className="num">{creators.size}</td>
                    <td className="num">{signedUp.size || DASH}</td>
                    <td className="num">{posted.size}</td>
                    <td className="num">{videos}</td>
                    <td className="num">{c._count.products}</td>
                    <td>
                      <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                        <Link className="btn sm" href={`/clients/${c.id}`}>Videos</Link>
                        <Link className="btn sm" href={`/campaigns?client=${c.id}`}>Campaigns</Link>
                        <Link className="btn sm" href={`/affiliates?client=${c.id}&view=list`}>Creators</Link>
                        <NewCampaign clientId={c.id} clientName={c.name} small />
                      </span>
                    </td>
                  </tr>
                );
              }) : (
                <tr><td colSpan={9} className="muted">No clients yet. Add one, or import a workbook.</td></tr>
              )}
            </tbody>
          </table>
        </section>
        <p className="help" style={{ margin: 0 }}>Creators counts each creator once per client, across all of its campaigns.</p>
      </div>
    </>
  );
}
