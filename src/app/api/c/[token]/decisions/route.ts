import { z } from 'zod';
import { body, checkOrigin, handle, HttpError, json } from '@/lib/api';
import { canDecide } from '@/lib/client-review';
import { prisma } from '@/lib/db';
import { sentTo, shareFromToken } from '@/lib/portal';

type Ctx = { params: Promise<{ token: string }> };
const B = z.object({ id: z.string().max(60), decision: z.enum(['APPROVED', 'NOT_APPROVED']), note: z.string().trim().max(500).nullable().optional() });

/** Public: a client approves or declines a creator from their link. Only creators sent to that client. */
export const POST = handle<Ctx>(async (req, ctx) => {
  checkOrigin(req);
  const { token } = await ctx.params;
  const share = await shareFromToken(token);
  if (!share?.clientId) throw new HttpError(404, 'This link is no longer active.');
  const b = B.parse(await body(req));
  const e = await prisma.engagement.findFirst({ where: { id: b.id, ...sentTo(share.clientId) } });
  if (!e) throw new HttpError(404, 'This creator is no longer on your list. Refresh the page.');
  if (!canDecide(e.status, e.clientDecision)) throw new HttpError(409, 'Work with this creator has already started. Please contact the MajorForm team to change it.');
  // Approving moves the creator to delivery. Declining takes back only that step.
  const status = b.decision === 'APPROVED' ? 'ARRANGE_DELIVERY' : e.status === 'ARRANGE_DELIVERY' ? 'SHORTLISTED' : e.status;
  const done = await prisma.engagement.updateMany({
    where: { id: e.id, status: e.status, clientSharedAt: { not: null } }, // unless the team moved it meanwhile
    data: { clientDecision: b.decision, clientDecidedAt: new Date(), clientDecidedVia: share.label ?? 'Client link', clientNote: b.note || null, status },
  });
  if (!done.count) throw new HttpError(409, 'This creator was just updated. Refresh the page and try again.');
  await prisma.auditLog.create({ data: { action: 'client.decision', entity: 'engagement', entityId: e.id, detail: { shareId: share.id, decision: b.decision, from: e.status, to: status } } });
  return json({ ok: true });
});
