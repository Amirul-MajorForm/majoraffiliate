import { z } from 'zod';
import { body, handle, HttpError, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

/** The team's decision on a sign-up. Also shown on the creator's profile and on the campaign. */
export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { approval } = z.object({ approval: z.enum(['APPROVED', 'NOT_APPROVED', 'PENDING']) }).parse(await body(req));
  const r = await prisma.formResponse.findUnique({ where: { id }, include: { recruitment: true } });
  if (!r?.recruitment) throw new HttpError(404, 'This sign-up is no longer in the directory.');
  const manualFields = [...new Set([...r.recruitment.manualFields, 'approval'])];
  await prisma.$transaction([
    prisma.recruitmentRecord.update({ where: { id: r.recruitment.id }, data: { approval, manualFields } }),
    ...(r.campaignId && r.affiliateId ? [prisma.engagement.updateMany({ where: { campaignId: r.campaignId, affiliateId: r.affiliateId }, data: { approval } })] : []),
    prisma.auditLog.create({ data: { userId: user.id, action: 'form.approval', entity: 'affiliate', entityId: r.affiliateId, detail: { responseId: id, approval } } }),
  ]);
  return json({ ok: true });
});
