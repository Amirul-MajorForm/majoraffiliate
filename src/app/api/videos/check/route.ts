import { z } from 'zod';
import { body, handle, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { checkLinks } from '@/lib/videos';

const B = z.object({ text: z.string().max(20000), affiliateId: z.string().nullable().optional() });

/** Preview pasted links: split, resolve short links, dedupe by video ID. Saves nothing. */
export const POST = handle(async (req) => {
  await requireUser(req);
  const b = B.parse(await body(req));
  const a = b.affiliateId ? await prisma.affiliate.findUnique({ where: { id: b.affiliateId }, select: { handle: true } }) : null;
  const checks = await checkLinks(b.text, { affiliateHandle: a?.handle ?? null });
  return json({ checks });
});
