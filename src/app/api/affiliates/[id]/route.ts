import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { MAX_MONEY } from '@/lib/format';
import { prisma } from '@/lib/db';
import type { Prisma } from '@prisma/client';

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  displayName: z.string().max(200).nullable().optional(),
  canLivestream: z.boolean().nullable().optional(),
  canVideo: z.boolean().nullable().optional(),
  talentFee: z.number().min(0).max(MAX_MONEY).nullable().optional(),
  gmv: z.number().min(0).max(MAX_MONEY).nullable().optional(),
  notes: z.string().max(20000).nullable().optional(),
  preferred: z.boolean().optional(),
});

export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = Patch.parse(await body(req));
  const a = await prisma.affiliate.findUnique({ where: { id } });
  if (!a) throw new HttpError(404, 'Affiliate not found.');
  const { preferred, ...fields } = b;
  const manual = new Set(a.manualFields);
  Object.keys(fields).forEach((k) => manual.add(k));
  const data: Prisma.AffiliateUpdateInput = { ...fields, manualFields: [...manual] };
  // Keep the original date when a preferred creator is marked again.
  if (preferred !== undefined) data.preferredAt = preferred ? a.preferredAt ?? new Date() : null;
  const updated = await prisma.affiliate.update({ where: { id }, data });
  if (Object.keys(fields).length) await prisma.auditLog.create({ data: { userId: user.id, action: 'affiliate.update', entity: 'affiliate', entityId: id, detail: fields } });
  if (preferred !== undefined && preferred !== !!a.preferredAt) {
    await prisma.auditLog.create({ data: { userId: user.id, action: preferred ? 'affiliate.preferred' : 'affiliate.unpreferred', entity: 'affiliate', entityId: id, detail: { handle: a.handle } } });
  }
  return json({ ok: true, affiliate: { id: updated.id } });
});

export const GET = handle<Ctx>(async (req, ctx) => {
  await requireUser(req);
  const { id } = await ctx.params;
  const a = await prisma.affiliate.findUnique({ where: { id }, select: { id: true, handle: true, displayName: true, followers: true, engagementRate: true, isBlacklisted: true, blacklistReason: true, lastRefreshedAt: true, enrichmentStatus: true } });
  if (!a) throw new HttpError(404, 'Affiliate not found.');
  return json(a);
});
