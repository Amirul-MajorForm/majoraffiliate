import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { Icon } from '@/components/Icon';
import { ago, DASH } from '@/lib/format';
import { CopyFormLink } from './FormActions';

export const metadata: Metadata = { title: 'Forms' };

export default async function FormsPage() {
  await pageUser();
  const forms = await prisma.form.findMany({
    orderBy: { createdAt: 'desc' },
    include: { client: { select: { id: true, name: true } }, campaign: { select: { id: true, name: true } }, _count: { select: { responses: true } }, responses: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
  });
  return (
    <>
      <PageHeader title="Forms" sub="Share a link, and the answers go straight into the app"><Link className="btn" href="/responses">See all responses</Link><Link className="btn pri" href="/forms/new"><Icon name="plus" size={14} />New form</Link></PageHeader>
      <div className="page">
        <section className="card table-wrap">
          <table className="t">
            <thead><tr><th>Form</th><th>Client</th><th>Campaign</th><th className="num">Answers</th><th>Last answer</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {forms.length ? forms.map((f) => (
                <tr key={f.id}>
                  <td className="wrapcell"><Link href={`/forms/${f.id}`} style={{ fontWeight: 600 }}>{f.title}</Link></td>
                  <td>{f.client ? <Link href={`/clients/${f.client.id}`}>{f.client.name}</Link> : DASH}</td>
                  <td>{f.campaign ? <Link href={`/campaigns/${f.campaign.id}`}>{f.campaign.name}</Link> : DASH}</td>
                  <td className="num">{f._count.responses}</td>
                  <td>{f.responses[0] ? ago(f.responses[0].createdAt) : DASH}</td>
                  <td><span className={`pill t-${f.closedAt ? 'neutral' : 'good'}`}>{f.closedAt ? 'Closed' : 'Open'}</span></td>
                  <td><span className="row" style={{ justifyContent: 'flex-end' }}><Link className="btn sm" href={`/forms/${f.id}?tab=edit`}>Edit</Link><CopyFormLink token={f.token} small /></span></td>
                </tr>
              )) : <tr><td colSpan={7} className="muted">No forms yet. Make one and share its link with creators.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
