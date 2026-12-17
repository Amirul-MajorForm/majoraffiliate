import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { applyPlan } from '@/lib/import';
import { enqueueVideoCheck, kick } from '@/lib/jobs';

type Ctx = { params: Promise<{ id: string }> };
export const maxDuration = 180;

export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch) throw new HttpError(404, 'Import not found.');
  if (batch.status !== 'PREVIEW') throw new HttpError(409, 'This import was already applied or discarded.');
  const s = await applyPlan(id, user.id);
  for (let i = 0; i < s.newVideoIds.length; i += 20) await enqueueVideoCheck(s.newVideoIds.slice(i, i + 20), 'import', user.id);
  kick();
  return json({ ok: true, summary: { ...s, newVideoIds: undefined } });
});
