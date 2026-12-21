import { z } from 'zod';
import { body, handle, HttpError, json, requireUser } from '@/lib/api';
import { openAccess } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { DEMO_TITLE, newShareToken } from '@/lib/portal';

const list = () =>
  prisma.clientShare.findMany({
    where: { clientId: null },
    orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
    select: { id: true, token: true, title: true, clientIds: true, label: true, createdAt: true, revokedAt: true, lastViewedAt: true, viewCount: true },
  });

/** Demo links: real videos from several clients, shown under one made-up brand name. Admins only. */
export const GET = handle(async (req) => {
  await requireUser(req, 'ADMIN');
  return json({ shares: await list(), loginOff: openAccess() });
});

const Input = z.object({
  title: z.string().trim().max(60).optional(),
  clientIds: z.array(z.string().min(1)).min(1, 'Pick at least one client.').max(50),
  label: z.string().trim().max(80).optional(),
});

export const POST = handle(async (req) => {
  const user = await requireUser(req, 'ADMIN');
  const b = Input.parse(await body(req));
  const found = await prisma.client.count({ where: { id: { in: b.clientIds } } });
  if (found !== new Set(b.clientIds).size) throw new HttpError(404, 'One of those clients no longer exists.');
  const s = await prisma.clientShare.create({
    data: { clientId: null, clientIds: [...new Set(b.clientIds)], title: b.title || DEMO_TITLE, label: b.label || null, token: newShareToken(), createdById: user.id },
  });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'share.create', entity: 'demo', entityId: s.id, detail: { title: s.title, clientIds: s.clientIds } } });
  return json({ shares: await list() }, 201);
});
