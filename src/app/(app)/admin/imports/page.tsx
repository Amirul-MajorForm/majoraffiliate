import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { dateTime } from '@/lib/format';
import { UploadForm } from './UploadForm';

export const metadata: Metadata = { title: 'Workbook import' };

export default async function ImportsPage() {
  await pageUser('ADMIN');
  const [batches, clients] = await Promise.all([
    prisma.importBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, filename: true, clientName: true, status: true, includePersonal: true, createdAt: true, appliedAt: true, summary: true } }),
    prisma.client.findMany({ orderBy: { name: 'asc' }, select: { name: true } }),
  ]);
  const tone: Record<string, string> = { PREVIEW: 'warn', APPLIED: 'good', DISCARDED: 'neutral' };
  const label: Record<string, string> = { PREVIEW: 'Waiting for review', APPLIED: 'Applied', DISCARDED: 'Discarded' };
  return (
    <>
      <PageHeader title="Workbook import" sub="Upload, review every row, then approve. Nothing is saved until you approve." />
      <div className="page">
        <section className="card pad" style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ fontSize: 15 }}>New import</h2>
          <UploadForm clients={clients.map((c) => c.name)} />
        </section>
        <section className="card table-wrap">
          <table className="t">
            <thead><tr><th>File</th><th>Client</th><th>Status</th><th>Uploaded</th><th>Result</th></tr></thead>
            <tbody>
              {batches.length ? batches.map((b) => {
                const s = b.summary as Record<string, number> | null;
                return (
                  <tr key={b.id}>
                    <td><Link href={`/admin/imports/${b.id}`} style={{ fontWeight: 600 }}>{b.filename}</Link>{b.includePersonal ? <span className="pill t-warn" style={{ marginLeft: 6 }}>With personal details</span> : null}</td>
                    <td>{b.clientName}</td>
                    <td><span className={`pill t-${tone[b.status]}`}>{label[b.status]}</span></td>
                    <td>{dateTime(b.createdAt)}</td>
                    <td className="small">{s ? `${s.affiliatesCreated} new creators, ${s.engagementsCreated} new campaign entries, ${s.videosCreated} new videos` : '\u2014'}</td>
                  </tr>
                );
              }) : <tr><td colSpan={5} className="muted">No imports yet.</td></tr>}
            </tbody>
          </table>
        </section>
        <p className="help" style={{ margin: 0 }}>The file is read in memory and not stored. Importing the same workbook again updates what is there and never creates duplicates. Fields someone edited by hand are kept.</p>
      </div>
    </>
  );
}
