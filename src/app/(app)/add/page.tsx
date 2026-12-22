import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { config } from '@/lib/config';
import { PageHeader } from '@/components/Shell';
import { AddAffiliate } from './AddAffiliate';
import { PasteFromSheet } from './PasteFromSheet';
import { VideoLinksForm } from '@/components/VideoLinksForm';

export const metadata: Metadata = { title: 'Add affiliate or videos' };

export default async function AddPage() {
  await pageUser();
  const campaigns = await prisma.campaign.findMany({ orderBy: [{ client: { name: 'asc' } }, { name: 'asc' }], select: { id: true, name: true, client: { select: { name: true } } } });
  const clients = await prisma.client.findMany({ orderBy: { name: 'asc' }, select: { name: true } });
  return (
    <>
      <PageHeader title="Add affiliate or videos" sub="Paste a handle or a link. We check for duplicates before anything is saved." />
      <div className="page" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', alignItems: 'start' }}>
        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 15 }}>Add an affiliate</h2>
            <p className="small muted" style={{ margin: '4px 0 0' }}>Accepts @username, username, a TikTok profile link, or profile screenshots.</p>
          </div>
          <AddAffiliate lookupsOn={!!config.apifyToken} screenshotsOn={!!config.anthropicKey} />
        </section>
        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 15 }}>Track client videos</h2>
            <p className="small muted" style={{ margin: '4px 0 0' }}>Videos are matched to creators by the handle in the link. Short links are opened to find the video.</p>
          </div>
          <VideoLinksForm campaigns={campaigns.map((c) => ({ id: c.id, label: `${c.client.name} · ${c.name}` }))} />
        </section>
        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 15 }}>Paste from Google Sheets</h2>
            <p className="small muted" style={{ margin: '4px 0 0' }}>Copy rows straight from a sign-up or tracker tab. Read the same way as a workbook upload, links included.</p>
          </div>
          <PasteFromSheet clients={clients.map((c) => c.name)} />
        </section>
      </div>
    </>
  );
}
