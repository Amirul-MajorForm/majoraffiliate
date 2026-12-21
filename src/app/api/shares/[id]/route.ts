import { handle, HttpError, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

/** Switch a client link off. It stops working at once and cannot be switched back on. */
export const DELETE = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const s = await prisma.clientShare.findUnique({ where: { id } });
  if (!s) throw new HttpError(404, 'Link not found.');
  if (!s.revokedAt) await prisma.clientShare.update({ where: { id }, data: { revokedAt: new Date() } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'share.revoke', entity: s.clientId ? 'client' : 'demo', entityId: s.clientId ?? id, detail: { shareId: id } } });
  return json({ ok: true });
});
