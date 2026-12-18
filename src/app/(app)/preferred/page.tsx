import type { Metadata } from 'next';
import { Directory } from '../affiliates/Directory';

export const metadata: Metadata = { title: 'Preferred' };

export default async function PreferredPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Directory sp={await searchParams} base="/preferred" />;
}
