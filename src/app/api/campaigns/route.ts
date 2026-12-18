import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

const B = z.object({
  clientId: z.string(),
  name: z.string().trim().min(1).max(160),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  products: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
});

export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const b = B.parse(await body(req));
  if (!(await prisma.client.findUnique({ where: { id: b.clientId } }))) throw new HttpError(404, 'Client not found.');
  if (await prisma.campaign.findUnique({ where: { clientId_name: { clientId: b.clientId, name: b.name } } })) throw new HttpError(409, 'This client already has a campaign with that name.');
  const c = await prisma.campaign.create({
    data: { clientId: b.clientId, name: b.name, startDate: b.startDate ? new Date(b.startDate) : null, endDate: b.endDate ? new Date(b.endDate) : null },
  });
  for (const name of b.products ?? []) {
    const p = await prisma.product.upsert({ where: { clientId_name: { clientId: b.clientId, name } }, update: {}, create: { clientId: b.clientId, name } });
    await prisma.campaignProduct.create({ data: { campaignId: c.id, productId: p.id } });
  }
  await prisma.auditLog.create({ data: { userId: user.id, action: 'campaign.create', entity: 'campaign', entityId: c.id } });
  return json({ id: c.id });
});

/** Clients and their campaigns, for pickers. */
export const GET = handle(async (req) => {
  await requireUser(req);
  const clients = await prisma.client.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, campaigns: { orderBy: [{ startDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], select: { id: true, name: true } } },
  });
  return json({ clients });
});
