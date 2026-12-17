import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import type { Prisma } from '@prisma/client';

type Ctx = { params: Promise<{ id: string }> };

/** Discard a preview. Its parsed rows (including any personal details) are deleted. */
export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch) throw new HttpError(404, 'Import not found.');
  if (batch.status !== 'PREVIEW') throw new HttpError(409, 'Only previews can be discarded.');
  await prisma.importBatch.update({ where: { id }, data: { status: 'DISCARDED', plan: { sheets: [], rows: [], campaigns: [], similarCampaigns: [], stats: {} } as Prisma.InputJsonValue } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'import.discard', entity: 'import', entityId: id } });
  return json({ ok: true });
});
