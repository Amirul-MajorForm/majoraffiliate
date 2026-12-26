import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };
const B = z.object({
  status: z.enum(['SHORTLISTED', 'CONTACTED', 'ARRANGE_DELIVERY', 'PENDING_CONTENT', 'CONTENT_POSTED', 'DECLINED', 'DROPPED']).optional(),
  approval: z.enum(['APPROVED', 'NOT_APPROVED', 'PENDING']).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  dueAt: z.string().nullable().optional(),
});

export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = B.parse(await body(req));
  const e = await prisma.engagement.findUnique({ where: { id } });
  if (!e) throw new HttpError(404, 'Not found.');
  const manual = new Set(e.manualFields);
  Object.keys(b).forEach((k) => manual.add(k));
  await prisma.engagement.update({
    where: { id },
    data: {
      status: b.status,
      approval: b.approval,
      notes: b.notes,
      dueAt: b.dueAt === undefined ? undefined : b.dueAt ? new Date(b.dueAt) : null,
      contactedAt: b.status === 'CONTACTED' && !e.contactedAt ? new Date() : undefined,
      postedAt: b.status === 'CONTENT_POSTED' && !e.postedAt ? new Date() : undefined,
      manualFields: [...manual],
    },
  });
  await prisma.affiliate.update({ where: { id: e.affiliateId }, data: { lastActivityAt: new Date() } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'engagement.update', entity: 'engagement', entityId: id, detail: b } });
  return json({ ok: true });
});

export const DELETE = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const e = await prisma.engagement.findUnique({ where: { id } });
  if (!e) throw new HttpError(404, 'Not found.');
  await prisma.engagement.delete({ where: { id } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'engagement.delete', entity: 'engagement', entityId: id, detail: { campaignId: e.campaignId, affiliateId: e.affiliateId } } });
  return json({ ok: true });
});
