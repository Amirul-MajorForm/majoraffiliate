import { prisma } from '@/lib/db';
import type { ClientOption } from './FormBuilder';

export async function clientOptions(): Promise<ClientOption[]> {
  const rows = await prisma.client.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, campaigns: { orderBy: { createdAt: 'desc' }, select: { name: true } } } });
  return rows.map((c) => ({ id: c.id, name: c.name, campaigns: c.campaigns.map((k) => k.name) }));
}
