import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { createAffiliate, lookupProfile } from '@/lib/affiliates';
import { parseOrResolve } from '@/lib/resolve';

/** Quick search used by pickers. */
export const GET = handle(async (req) => {
  await requireUser(req);
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().replace(/^@/, '').toLowerCase();
  const rows = await prisma.affiliate.findMany({
    where: q ? { OR: [{ handle: { contains: q } }, { displayName: { contains: q, mode: 'insensitive' } }, { handles: { some: { handle: { contains: q } } } }] } : {},
    orderBy: [{ followers: { sort: 'desc', nulls: 'last' } }],
    take: 10,
    select: { id: true, handle: true, displayName: true, avatarUrl: true, followers: true, isBlacklisted: true, blacklistReason: true, blacklistedBy: true, blacklistedAt: true },
  });
  return json({ affiliates: rows });
});

const Create = z.object({
  input: z.string().min(1).max(300),
  manual: z.boolean().optional(),
  canLivestream: z.boolean().nullable().optional(),
  canVideo: z.boolean().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
});

/** Save an affiliate once. Uses the cached preview lookup when there is one. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const b = Create.parse(await body(req));
  const p = await parseOrResolve(b.input);
  if (!p.ok) throw new HttpError(400, p.error);
  let data = null;
  if (!b.manual) {
    const r = await lookupProfile(p.handle, { trigger: 'add', userId: user.id, useCache: true });
    if (r.ok) data = r.data;
  }
  const res = await createAffiliate({ handle: p.handle, data, userId: user.id, canLivestream: b.canLivestream, canVideo: b.canVideo, notes: b.notes });
  if (res.created) await prisma.auditLog.create({ data: { userId: user.id, action: 'affiliate.create', entity: 'affiliate', entityId: res.affiliate.id, detail: { handle: res.affiliate.handle, manual: !data } } });
  return json({ id: res.affiliate.id, handle: res.affiliate.handle, created: res.created, handleChangedFrom: res.handleChangedFrom ?? null, enriched: !!data });
});
