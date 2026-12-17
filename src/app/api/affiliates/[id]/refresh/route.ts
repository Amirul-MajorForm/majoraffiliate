import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { enqueueProfileRefresh, kick } from '@/lib/jobs';
import { config } from '@/lib/config';

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  if (!(await prisma.affiliate.findUnique({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Affiliate not found.');
  if (!config.apifyToken) throw new HttpError(503, 'TikTok lookups are off: no Apify token is set. You can still edit this profile by hand.');
  const job = await enqueueProfileRefresh(id, 'manual', user.id);
  kick();
  return json({ jobId: job.id });
});
