import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { enrichVideo } from '@/lib/videos';
import { removeVideoFile } from '@/lib/video-files';

type Ctx = { params: Promise<{ id: string }> };

/** Check the video again now (cover, availability). */
export const POST = handle<Ctx>(async (req, ctx) => {
  await requireUser(req);
  const { id } = await ctx.params;
  if (!(await prisma.trackedVideo.findUnique({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Video not found.');
  const v = await enrichVideo(id);
  return json({ ok: true, state: v.state, error: v.error });
});

export const DELETE = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const v = await prisma.trackedVideo.findUnique({ where: { id } });
  if (!v) throw new HttpError(404, 'Video not found.');
  await prisma.trackedVideo.delete({ where: { id } });
  await removeVideoFile(v.fileKey);
  await removeVideoFile(v.coverKey);
  await prisma.auditLog.create({ data: { userId: user.id, action: 'video.delete', entity: 'video', entityId: id, detail: { url: v.url } } });
  return json({ ok: true });
});

const Patch = z.object({ campaignId: z.string().min(1).nullable() });

/**
 * Move a video to another campaign (and so another client), or take it out of any campaign.
 * The creator is added to the new campaign as Content posted, the same as when a link is added.
 */
export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = Patch.parse(await body(req));
  const v = await prisma.trackedVideo.findUnique({ where: { id }, include: { campaign: { select: { name: true, client: { select: { name: true } } } } } });
  if (!v) throw new HttpError(404, 'Video not found.');
  const to = b.campaignId ? await prisma.campaign.findUnique({ where: { id: b.campaignId }, include: { client: { select: { name: true } } } }) : null;
  if (b.campaignId && !to) throw new HttpError(404, 'Campaign not found.');
  if ((v.campaignId ?? null) === (b.campaignId ?? null)) return json({ ok: true, changed: false });
  let engagementId: string | null = null;
  if (to && v.affiliateId) {
    const e = await prisma.engagement.upsert({
      where: { campaignId_affiliateId: { campaignId: to.id, affiliateId: v.affiliateId } },
      update: {},
      create: { campaignId: to.id, affiliateId: v.affiliateId, status: 'CONTENT_POSTED', postedAt: v.postedAt ?? new Date(), createdById: user.id },
    });
    engagementId = e.id;
  }
  await prisma.trackedVideo.update({ where: { id }, data: { campaignId: to?.id ?? null, engagementId } });
  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: 'video.move',
      entity: 'video',
      entityId: id,
      detail: { from: v.campaign ? `${v.campaign.client.name} · ${v.campaign.name}` : null, to: to ? `${to.client.name} · ${to.name}` : null },
    },
  });
  return json({ ok: true, changed: true });
});
