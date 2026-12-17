import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle<Ctx>(async (req, ctx) => {
  await requireUser(req);
  const { id } = await ctx.params;
  const job = await prisma.refreshJob.findUnique({ where: { id }, select: { id: true, status: true, error: true, finishedAt: true } });
  if (!job) throw new HttpError(404, 'Job not found.');
  return json(job);
});
