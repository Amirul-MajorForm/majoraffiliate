import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

export const GET = handle(async (req) => {
  await requireUser(req);
  const clients = await prisma.client.findMany({ orderBy: { name: 'asc' }, include: { campaigns: { orderBy: { name: 'asc' }, select: { id: true, name: true } } } });
  return json({ clients });
});

const B = z.object({ name: z.string().trim().min(1).max(120) });
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const { name } = B.parse(await body(req));
  if (await prisma.client.findUnique({ where: { name } })) throw new HttpError(409, 'A client with that name already exists.');
  const c = await prisma.client.create({ data: { name } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'client.create', entity: 'client', entityId: c.id } });
  return json({ id: c.id });
});
