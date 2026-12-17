import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };
const B = z.object({ role: z.enum(['ADMIN', 'MEMBER']).optional(), active: z.boolean().optional(), name: z.string().trim().min(1).max(120).optional() });

export const PATCH = handle<Ctx>(async (req, ctx) => {
  const admin = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const b = B.parse(await body(req));
  if (id === admin.id && (b.role === 'MEMBER' || b.active === false)) throw new HttpError(400, 'You cannot remove your own admin access.');
  const u = await prisma.user.findUnique({ where: { id } });
  if (!u) throw new HttpError(404, 'User not found.');
  await prisma.user.update({ where: { id }, data: b });
  if (b.active === false) await prisma.session.deleteMany({ where: { userId: id } });
  await prisma.auditLog.create({ data: { userId: admin.id, action: 'user.update', entity: 'user', entityId: id, detail: b } });
  return json({ ok: true });
});
