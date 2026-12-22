import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { body, handle, HttpError, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { buildPlan } from '@/lib/import';
import { MAX_PASTE_COLS, MAX_PASTE_ROWS, pastedWorkbook, tabName } from '@/lib/import-paste';

export const maxDuration = 120;

const Cell = z.union([z.string().max(5000), z.object({ text: z.string().max(5000), href: z.string().max(2000).optional() })]);
const Input = z.object({
  clientName: z.string().trim().min(1, 'Choose which client these rows are for.').max(120),
  sheetName: z.string().trim().max(100).optional(),
  includePersonal: z.boolean(),
  rows: z.array(z.array(Cell).max(MAX_PASTE_COLS * 2)).min(1, 'Paste some rows first.').max(MAX_PASTE_ROWS + 6, `Paste at most ${MAX_PASTE_ROWS} rows at a time.`),
});

/** Rows pasted from a Google Sheet: build the same preview as an uploaded workbook. Nothing is saved until it's applied. */
export const POST = handle(async (req) => {
  const user = await requireUser(req, 'ADMIN');
  const b = Input.parse(await body(req));
  const sheet = tabName(b.sheetName || 'Pasted');
  let made;
  try {
    made = await pastedWorkbook(b.rows, sheet);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const { plan } = await buildPlan(made.buffer, { clientName: b.clientName, includePersonal: b.includePersonal });
  if (!plan.rows.length) throw new HttpError(400, 'No rows with a TikTok handle were found in what you pasted.');
  // Same rows pasted again under the same tab name hash the same, so the preview can say so.
  const fileHash = createHash('sha256').update(JSON.stringify([sheet, b.rows])).digest('hex');
  const previous = await prisma.importBatch.findFirst({ where: { fileHash, status: 'APPLIED' }, orderBy: { appliedAt: 'desc' } });
  const batch = await prisma.importBatch.create({
    data: { filename: `Pasted: ${sheet}`, fileHash, clientName: b.clientName, includePersonal: b.includePersonal, plan: plan as unknown as Prisma.InputJsonValue, createdById: user.id },
  });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'import.preview', entity: 'import', entityId: batch.id, detail: { pasted: true, sheet, rows: plan.rows.length } } });
  return json({ id: batch.id, sameFileAppliedAt: previous?.appliedAt ?? null, headerAdded: made.headerAdded });
});
