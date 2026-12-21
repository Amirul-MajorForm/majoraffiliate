import { z } from 'zod';
import { body, handle, HttpError, json, requireUser } from '@/lib/api';
import { openAccess } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { newShareToken } from '@/lib/portal';

type Ctx = { params: Promise<{ id: string }> };

const list = (clientId: string) =>
  prisma.clientShare.findMany({
    where: { clientId },
    orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
    select: { id: true, token: true, label: true, createdAt: true, revokedAt: true, lastViewedAt: true, viewCount: true },
  });

/** The client's read-only links. Team admins only. */
export const GET = handle<Ctx>(async (req, ctx) => {
  await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  return json({ shares: await list(id), loginOff: openAccess() });
});

const Input = z.object({ label: z.string().trim().max(80).optional() });

/** New read-only link for this client. */
export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const { label } = Input.parse(await body(req));
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true } });
  if (!client) throw new HttpError(404, 'Client not found.');
  const s = await prisma.clientShare.create({ data: { clientId: id, token: newShareToken(), label: label || null, createdById: user.id } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'share.create', entity: 'client', entityId: id, detail: { shareId: s.id, label: s.label } } });
  return json({ shares: await list(id) }, 201);
});
