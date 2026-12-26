import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

const B = z.object({
  campaignId: z.string(),
  affiliateId: z.string(),
  status: z.enum(['SHORTLISTED', 'CONTACTED', 'ARRANGE_DELIVERY', 'PENDING_CONTENT', 'CONTENT_POSTED', 'DECLINED', 'DROPPED']).optional(),
  notes: z.string().max(5000).nullable().optional(),
  productIds: z.array(z.string()).max(20).optional(),
  overrideReason: z.string().max(1000).optional(),
});

/** Attach an affiliate to a campaign. Blacklisted creators need an explicit reason. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const b = B.parse(await body(req));
  const [a, c] = await Promise.all([
    prisma.affiliate.findUnique({ where: { id: b.affiliateId } }),
    prisma.campaign.findUnique({ where: { id: b.campaignId } }),
  ]);
  if (!a || !c) throw new HttpError(404, 'Affiliate or campaign not found.');
  if (a.isBlacklisted && !b.overrideReason?.trim()) {
    throw new HttpError(409, `@${a.handle} is blacklisted: ${a.blacklistReason} (${a.blacklistedBy})`, { blacklisted: true });
  }
  const existing = await prisma.engagement.findUnique({ where: { campaignId_affiliateId: { campaignId: c.id, affiliateId: a.id } } });
  if (existing) throw new HttpError(409, `@${a.handle} is already in this campaign.`);
  const e = await prisma.engagement.create({
    data: {
      campaignId: c.id,
      affiliateId: a.id,
      status: b.status ?? 'SHORTLISTED',
      notes: b.notes ?? null,
      contactedAt: b.status === 'CONTACTED' ? new Date() : null,
      blacklistOverrideReason: a.isBlacklisted ? b.overrideReason : null,
      createdById: user.id,
      products: b.productIds?.length ? { create: b.productIds.map((productId) => ({ productId })) } : undefined,
    },
  });
  await prisma.affiliate.update({ where: { id: a.id }, data: { lastActivityAt: new Date() } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'engagement.create', entity: 'engagement', entityId: e.id, detail: { override: a.isBlacklisted ? b.overrideReason : undefined } } });
  return json({ id: e.id });
});
