import { handle, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

/** Restricted personal details. Admin only. */
export const GET = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN', { signedIn: true });
  const { id } = await ctx.params;
  const contacts = await prisma.restrictedContact.findMany({ where: { affiliateId: id }, orderBy: { createdAt: 'desc' } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'contacts.view', entity: 'affiliate', entityId: id } });
  return json({ contacts });
});

export const DELETE = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN', { signedIn: true });
  const { id } = await ctx.params;
  const r = await prisma.restrictedContact.deleteMany({ where: { affiliateId: id } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'contacts.delete', entity: 'affiliate', entityId: id, detail: { count: r.count } } });
  return json({ ok: true, deleted: r.count });
});
