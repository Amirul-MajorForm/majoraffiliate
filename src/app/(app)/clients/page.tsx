import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { date, DASH } from '@/lib/format';
import { NewClient, NewCampaign } from './ClientForms';

export const metadata: Metadata = { title: 'Clients & campaigns' };

export default async function ClientsPage() {
  await pageUser();
  const clients = await prisma.client.findMany({
    orderBy: { name: 'asc' },
    include: {
      campaigns: { orderBy: [{ startDate: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }], include: { _count: { select: { engagements: true, videos: true } }, engagements: { select: { status: true } } } },
      _count: { select: { recruitments: true, products: true } },
    },
  });
  return (
    <>
      <PageHeader title="Clients & campaigns" sub={`${clients.length} client${clients.length === 1 ? '' : 's'}`}>
        <NewClient />
      </PageHeader>
      <div className="page">
        {clients.length === 0 ? <div className="card empty">No clients yet. Add one, or import a workbook.</div> : null}
        {clients.map((c) => (
          <section key={c.id} id={`client-${c.id}`} className="card">
            <div className="row wrap pad" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="grow">
                <h2 style={{ fontSize: 16 }}>{c.name}</h2>
                <div className="small muted">{c.campaigns.length} campaigns · {c._count.products} products · {c._count.recruitments} recruitment answers</div>
              </div>
              <Link className="btn" href={`/affiliates?client=${c.id}&view=list`}>Creators for {c.name}</Link>
              <NewCampaign clientId={c.id} clientName={c.name} />
            </div>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Campaign</th><th>Dates</th><th className="num">Creators</th><th className="num">Posted</th><th className="num">Pending</th><th className="num">Videos</th></tr></thead>
                <tbody>
                  {c.campaigns.length ? c.campaigns.map((k) => {
                    const posted = k.engagements.filter((e) => e.status === 'CONTENT_POSTED').length;
                    const pending = k.engagements.filter((e) => e.status === 'PENDING_CONTENT' || e.status === 'CONTACTED').length;
                    return (
                      <tr key={k.id}>
                        <td><Link href={`/campaigns/${k.id}`} style={{ fontWeight: 600 }}>{k.name}</Link></td>
                        <td>{k.startDate ? `${date(k.startDate)}${k.endDate ? ` to ${date(k.endDate)}` : ''}` : DASH}</td>
                        <td className="num">{k._count.engagements}</td>
                        <td className="num">{posted}</td>
                        <td className="num">{pending}</td>
                        <td className="num">{k._count.videos}</td>
                      </tr>
                    );
                  }) : <tr><td colSpan={6} className="muted">No campaigns yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
