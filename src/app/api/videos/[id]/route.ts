import { handle, json, requireUser, HttpError } from '@/lib/api';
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
