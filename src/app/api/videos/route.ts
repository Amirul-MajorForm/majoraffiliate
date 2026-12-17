import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { checkLinks, saveLinks } from '@/lib/videos';
import { enqueueVideoCheck, kick } from '@/lib/jobs';

const B = z.object({
  text: z.string().max(20000),
  affiliateId: z.string().nullable().optional(),
  campaignId: z.string().nullable().optional(),
  includeOtherAuthor: z.boolean().optional(),
  overrideReason: z.string().max(1000).optional(),
});

export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const b = B.parse(await body(req));
  const a = b.affiliateId ? await prisma.affiliate.findUnique({ where: { id: b.affiliateId } }) : null;
  if (b.affiliateId && !a) throw new HttpError(404, 'Affiliate not found.');
  if (b.campaignId && !(await prisma.campaign.findUnique({ where: { id: b.campaignId }, select: { id: true } }))) throw new HttpError(404, 'Campaign not found.');
  if (a?.isBlacklisted && b.campaignId) {
    const existing = await prisma.engagement.findUnique({ where: { campaignId_affiliateId: { campaignId: b.campaignId, affiliateId: a.id } } });
    if (!existing && !b.overrideReason?.trim()) {
      throw new HttpError(409, `@${a.handle} is blacklisted: ${a.blacklistReason}`, { blacklisted: true });
    }
  }
  const checks = await checkLinks(b.text, { affiliateHandle: a?.handle ?? null });
  if (!a && b.campaignId && !b.overrideReason?.trim()) {
    // No affiliate chosen: the links decide who made the videos, so check those creators against the blacklist too.
    const handles = [...new Set(checks.map((c) => c.authorHandle).filter((h): h is string => !!h))];
    const bl = handles.length ? await prisma.affiliate.findFirst({ where: { isBlacklisted: true, OR: [{ handle: { in: handles } }, { handles: { some: { handle: { in: handles } } } }] } }) : null;
    if (bl) throw new HttpError(409, `@${bl.handle} is blacklisted: ${bl.blacklistReason}`, { blacklisted: true, handle: bl.handle });
  }
  const saved = await prisma.$transaction((tx) => saveLinks(checks, { affiliateId: b.affiliateId, campaignId: b.campaignId, userId: user.id, includeOtherAuthor: b.includeOtherAuthor }, tx));
  if (a?.isBlacklisted && b.campaignId && b.overrideReason) {
    await prisma.engagement.updateMany({ where: { campaignId: b.campaignId, affiliateId: a.id }, data: { blacklistOverrideReason: b.overrideReason } });
  }
  if (saved.length) {
    await enqueueVideoCheck(saved.map((v) => v.id), 'add', user.id);
    kick();
  }
  await prisma.auditLog.create({ data: { userId: user.id, action: 'videos.add', entity: 'video', detail: { count: saved.length, affiliateId: b.affiliateId, campaignId: b.campaignId } } });
  return json({ saved: saved.length, checks });
});
