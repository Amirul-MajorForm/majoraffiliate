import { z } from 'zod';
import { body, handle, HttpError, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { SIGNUP_CAMPAIGN } from '@/lib/import';

const B = z.object({
  share: z.boolean(),
  engagementIds: z.array(z.string()).max(200).default([]),
  responseIds: z.array(z.string()).max(200).default([]),
  /** Put the chosen responses on this campaign instead of their form's own. */
  campaignId: z.string().nullable().optional(),
});

/** Send creators to their client's page for approval and tracking, or take them off it. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const b = B.parse(await body(req));
  if (!b.engagementIds.length && !b.responseIds.length) throw new HttpError(400, 'Choose at least one creator.');
  if (b.campaignId && !(await prisma.campaign.findUnique({ where: { id: b.campaignId }, select: { id: true } }))) throw new HttpError(404, 'Campaign not found.');
  const ids = new Set(b.engagementIds);
  const skipped: { handle: string; reason: string }[] = [];

  const responses = await prisma.formResponse.findMany({ where: { id: { in: b.responseIds } }, include: { affiliate: true, recruitment: { select: { approval: true } }, form: { select: { clientId: true } } } });
  for (const r of responses) {
    if (!b.share || (r.engagementId && !b.campaignId)) {
      if (r.engagementId) ids.add(r.engagementId);
      continue;
    }
    const a = r.affiliate;
    if (!a) { skipped.push({ handle: r.handle, reason: 'no longer in the directory' }); continue; }
    if (a.isBlacklisted) { skipped.push({ handle: a.handle, reason: 'blacklisted' }); continue; }
    if (r.recruitment?.approval === 'NOT_APPROVED') { skipped.push({ handle: a.handle, reason: 'marked Not approved by your team' }); continue; }
    let campaignId = b.campaignId ?? r.campaignId;
    if (!campaignId && r.form.clientId) {
      const where = { clientId_name: { clientId: r.form.clientId, name: SIGNUP_CAMPAIGN } };
      campaignId = (await prisma.campaign.upsert({ where, update: {}, create: where.clientId_name })).id;
    }
    if (!campaignId) { skipped.push({ handle: a.handle, reason: 'no client on the form, so choose a campaign' }); continue; }
    const e = await prisma.engagement.upsert({
      where: { campaignId_affiliateId: { campaignId, affiliateId: a.id } },
      update: {},
      create: { campaignId, affiliateId: a.id, status: 'SHORTLISTED', approval: r.recruitment?.approval, createdById: user.id },
    });
    await prisma.formResponse.update({ where: { id: r.id }, data: { campaignId, engagementId: e.id } });
    ids.add(e.id);
  }

  const rows = await prisma.engagement.findMany({ where: { id: { in: [...ids] } }, include: { affiliate: { select: { handle: true, isBlacklisted: true } }, campaign: { select: { client: { select: { id: true, name: true } } } } } });
  const ok = rows.filter((e) => {
    if (!b.share) return true;
    const reason = e.affiliate.isBlacklisted ? 'blacklisted' : e.approval === 'NOT_APPROVED' ? 'marked Not approved by your team' : null;
    if (reason) skipped.push({ handle: e.affiliate.handle, reason });
    return !reason;
  });
  const okIds = ok.map((e) => e.id);
  const changed = await prisma.engagement.updateMany({ where: { id: { in: okIds }, clientSharedAt: b.share ? null : { not: null } }, data: { clientSharedAt: b.share ? new Date() : null } });
  await prisma.auditLog.create({ data: { userId: user.id, action: b.share ? 'client.send' : 'client.unsend', entity: 'engagement', detail: { engagementIds: okIds } } });

  // A client without a live link would never see them, so say so.
  const clients = [...new Map(ok.map((e) => [e.campaign.client.id, e.campaign.client])).values()];
  const live = await prisma.clientShare.findMany({ where: { clientId: { in: clients.map((c) => c.id) }, revokedAt: null }, select: { clientId: true } });
  const linked = new Set(live.map((s) => s.clientId));
  return json({ count: ok.length, changed: changed.count, skipped, clients: clients.map((c) => ({ ...c, hasLink: linked.has(c.id) })) });
});
