import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import type { Prisma } from '@prisma/client';

type Ctx = { params: Promise<{ id: string }> };

const Row = z.object({ skip: z.boolean().optional(), campaign: z.string().max(160).optional(), match: z.string().max(60).optional(), handle: z.string().max(80).optional() });
const B = z.object({
  rows: z.record(z.string(), Row.nullable()).optional(),
  mergeCampaigns: z.record(z.string(), z.string().nullable()).optional(),
});

/** Save decisions on rows that need review. */
export const PATCH = handle<Ctx>(async (req, ctx) => {
  await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const b = B.parse(await body(req));
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch) throw new HttpError(404, 'Import not found.');
  if (batch.status !== 'PREVIEW') throw new HttpError(409, 'This import is no longer editable.');
  const d = (batch.decisions ?? {}) as { rows?: Record<string, unknown>; mergeCampaigns?: Record<string, string> };
  const rows = { ...(d.rows ?? {}) };
  for (const [k, v] of Object.entries(b.rows ?? {})) {
    if (v === null) delete rows[k];
    else rows[k] = { ...((rows[k] as object) ?? {}), ...v };
  }
  const merge = { ...(d.mergeCampaigns ?? {}) };
  for (const [k, v] of Object.entries(b.mergeCampaigns ?? {})) {
    if (v === null) delete merge[k];
    else merge[k] = v;
  }
  await prisma.importBatch.update({ where: { id }, data: { decisions: { rows, mergeCampaigns: merge } as Prisma.InputJsonValue } });
  return json({ ok: true });
});
