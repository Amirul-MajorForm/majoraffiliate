import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { buildPlan } from '@/lib/import';
import type { Prisma } from '@prisma/client';

export const maxDuration = 120;

/** Upload a workbook and build a preview. The file is parsed in memory and not stored. Admin only. */
export const POST = handle(async (req) => {
  const user = await requireUser(req, 'ADMIN');
  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, 'Upload the workbook as a form.');
  const file = form.get('file');
  const clientName = String(form.get('clientName') ?? '').trim();
  const includePersonal = form.get('includePersonal') === 'true';
  if (!(file instanceof File)) throw new HttpError(400, 'Choose an .xlsx file.');
  if (!/\.xlsx$/i.test(file.name)) throw new HttpError(400, 'Only .xlsx files are supported.');
  if (file.size > 15 * 1024 * 1024) throw new HttpError(400, 'File is over 15 MB.');
  if (!clientName) throw new HttpError(400, 'Choose which client this workbook is for.');
  let built;
  try {
    built = await buildPlan(Buffer.from(await file.arrayBuffer()), { clientName, includePersonal });
  } catch {
    throw new HttpError(400, 'Could not read that workbook. Is it a valid .xlsx file?');
  }
  if (!built.plan.rows.length) throw new HttpError(400, 'No rows with a TikTok handle column were found.');
  const previous = await prisma.importBatch.findFirst({ where: { fileHash: built.fileHash, status: 'APPLIED' }, orderBy: { appliedAt: 'desc' } });
  const batch = await prisma.importBatch.create({
    data: {
      filename: file.name.slice(0, 200),
      fileHash: built.fileHash,
      clientName,
      includePersonal,
      plan: built.plan as unknown as Prisma.InputJsonValue,
      createdById: user.id,
    },
  });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'import.preview', entity: 'import', entityId: batch.id, detail: { filename: file.name, rows: built.plan.rows.length } } });
  return json({ id: batch.id, sameFileAppliedAt: previous?.appliedAt ?? null });
});
