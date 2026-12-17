import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  displayName: z.string().max(200).nullable().optional(),
  canLivestream: z.boolean().nullable().optional(),
  canVideo: z.boolean().nullable().optional(),
  notes: z.string().max(20000).nullable().optional(),
});

export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = Patch.parse(await body(req));
  const a = await prisma.affiliate.findUnique({ where: { id } });
  if (!a) throw new HttpError(404, 'Affiliate not found.');
  const manual = new Set(a.manualFields);
  Object.keys(b).forEach((k) => manual.add(k));
  const updated = await prisma.affiliate.update({ where: { id }, data: { ...b, manualFields: [...manual] } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'affiliate.update', entity: 'affiliate', entityId: id, detail: b } });
  return json({ ok: true, affiliate: { id: updated.id } });
});

export const GET = handle<Ctx>(async (req, ctx) => {
  await requireUser(req);
  const { id } = await ctx.params;
  const a = await prisma.affiliate.findUnique({ where: { id }, select: { id: true, handle: true, displayName: true, followers: true, engagementRate: true, isBlacklisted: true, blacklistReason: true, lastRefreshedAt: true, enrichmentStatus: true } });
  if (!a) throw new HttpError(404, 'Affiliate not found.');
  return json(a);
});
