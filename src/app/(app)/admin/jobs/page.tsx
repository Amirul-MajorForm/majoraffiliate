import type { Metadata } from 'next';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { jobStatus } from '@/lib/job-status';
import { JobsPanel } from './JobsPanel';

export const metadata: Metadata = { title: 'Background jobs' };

export default async function JobsPage() {
  await pageUser('ADMIN');
  const s = await jobStatus();
  return (
    <>
      <PageHeader title="Background jobs" sub="Stats refreshes, video downloads and profile lookups. Updates every 15 seconds." />
      <div className="page">
        <JobsPanel status={JSON.parse(JSON.stringify(s))} />
      </div>
    </>
  );
}
