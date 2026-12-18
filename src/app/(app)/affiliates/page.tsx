import type { Metadata } from 'next';
import { Directory } from './Directory';

export const metadata: Metadata = { title: 'Affiliates' };

export default async function AffiliatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Directory sp={await searchParams} base="/affiliates" />;
}
