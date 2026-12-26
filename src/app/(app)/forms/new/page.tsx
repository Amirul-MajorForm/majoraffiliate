import type { Metadata } from 'next';
import Link from 'next/link';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { FormBuilder } from '../FormBuilder';
import { clientOptions } from '../clients';

export const metadata: Metadata = { title: 'New form' };

export default async function NewFormPage() {
  await pageUser();
  return (
    <>
      <PageHeader title="New form" crumbs={<Link href="/forms">Forms</Link>} />
      <div className="page"><FormBuilder clients={await clientOptions()} /></div>
    </>
  );
}
