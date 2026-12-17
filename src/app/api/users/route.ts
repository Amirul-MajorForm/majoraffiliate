import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { issueUserToken } from '@/lib/auth';

export const GET = handle(async (req) => {
  await requireUser(req, 'ADMIN');
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, email: true, name: true, role: true, active: true, createdAt: true, passwordHash: true } });
  return json({ users: users.map(({ passwordHash, ...u }) => ({ ...u, hasPassword: !!passwordHash })) });
});

const B = z.object({ email: z.string().trim().toLowerCase().email().max(200), name: z.string().trim().min(1).max(120), role: z.enum(['ADMIN', 'MEMBER']) });

/** Invite a user. Returns a one-time link to share with them; it expires in 72 hours. */
export const POST = handle(async (req) => {
  const admin = await requireUser(req, 'ADMIN');
  const b = B.parse(await body(req));
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw new HttpError(409, 'Someone with that email already has an account.');
  const user = await prisma.user.create({ data: { email: b.email, name: b.name, role: b.role } });
  const { url } = await issueUserToken(user.id, 'INVITE', admin.id);
  await prisma.auditLog.create({ data: { userId: admin.id, action: 'user.invite', entity: 'user', entityId: user.id, detail: { email: b.email, role: b.role } } });
  return json({ id: user.id, inviteUrl: url });
});
