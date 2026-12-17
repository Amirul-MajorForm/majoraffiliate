import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { issueUserToken } from '@/lib/auth';

type Ctx = { params: Promise<{ id: string }> };

/** Admin-issued password reset link (24 hours). Signs the user out everywhere once used. */
export const POST = handle<Ctx>(async (req, ctx) => {
  const admin = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const u = await prisma.user.findUnique({ where: { id } });
  if (!u) throw new HttpError(404, 'User not found.');
  const { url } = await issueUserToken(id, u.passwordHash ? 'RESET' : 'INVITE', admin.id);
  await prisma.auditLog.create({ data: { userId: admin.id, action: 'user.reset_link', entity: 'user', entityId: id } });
  return json({ url });
});
