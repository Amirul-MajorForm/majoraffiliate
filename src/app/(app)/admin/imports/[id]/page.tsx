import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { dateTime } from '@/lib/format';
import type { Decisions, Plan } from '@/lib/import';
import { ImportReview } from './ImportReview';
import { MoveImport } from './MoveImport';

export const metadata: Metadata = { title: 'Import preview' };

export default async function ImportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await pageUser('ADMIN');
  const { id } = await params;
  const sp = await searchParams;
  const b = await prisma.importBatch.findUnique({ where: { id } });
  if (!b) notFound();
  const clients = b.status === 'APPLIED' ? (await prisma.client.findMany({ orderBy: { name: 'asc' }, select: { name: true } })).map((c) => c.name) : [];
  const plan = b.plan as unknown as Plan;
  // Personal details never leave the server for the preview: only whether a row has them.
  const rows = (plan.rows ?? []).map(({ personal, ...r }) => ({ ...r, hasPersonal: !!(personal && (personal.realName || personal.whatsapp || personal.address)) }));
  return (
    <>
      <PageHeader title={b.filename} crumbs={<><Link href="/admin/imports">Workbook import</Link> / Preview</>} sub={`${b.clientName} · uploaded ${dateTime(b.createdAt)}${b.includePersonal ? ' · with personal details' : ' · personal details left out'}`} />
      <div className="page">
        {sp.again && b.status === 'PREVIEW' ? <div className="notice info">This exact file was imported before. Approving again only fills gaps and moves statuses forward. Nothing is duplicated.</div> : null}
        {b.status === 'PREVIEW' ? <div className="notice info">Everything approved here is filed under <b>{b.clientName}</b>. If that's the wrong client, discard this preview and upload again.</div> : null}
        {b.status === 'APPLIED' ? <MoveImport id={b.id} current={b.clientName} clients={clients} /> : null}
        <ImportReview
          id={b.id}
          status={b.status}
          sheets={plan.sheets ?? []}
          rows={rows}
          stats={plan.stats ?? {}}
          campaigns={plan.campaigns ?? []}
          similar={plan.similarCampaigns ?? []}
          decisions={(b.decisions ?? {}) as Decisions}
          summary={b.summary as Record<string, number> | null}
        />
      </div>
    </>
  );
}
