import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };
const B = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  addProduct: z.string().trim().min(1).max(160).optional(),
});

export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = B.parse(await body(req));
  const c = await prisma.campaign.findUnique({ where: { id } });
  if (!c) throw new HttpError(404, 'Campaign not found.');
  await prisma.campaign.update({
    where: { id },
    data: {
      name: b.name,
      notes: b.notes,
      startDate: b.startDate === undefined ? undefined : b.startDate ? new Date(b.startDate) : null,
      endDate: b.endDate === undefined ? undefined : b.endDate ? new Date(b.endDate) : null,
    },
  });
  if (b.addProduct) {
    const p = await prisma.product.upsert({ where: { clientId_name: { clientId: c.clientId, name: b.addProduct } }, update: {}, create: { clientId: c.clientId, name: b.addProduct } });
    await prisma.campaignProduct.upsert({ where: { campaignId_productId: { campaignId: id, productId: p.id } }, update: {}, create: { campaignId: id, productId: p.id } });
  }
  await prisma.auditLog.create({ data: { userId: user.id, action: 'campaign.update', entity: 'campaign', entityId: id, detail: b } });
  return json({ ok: true });
});
