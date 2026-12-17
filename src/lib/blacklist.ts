import { prisma } from './db';
import type { SessionUser } from './auth';
import { HttpError } from './api';

/** Any signed-in team member may add or remove; a reason is always required. */
export async function setBlacklist(affiliateId: string, action: 'ADD' | 'REMOVE', reasonRaw: string, user: SessionUser) {
  const reason = String(reasonRaw ?? '').trim();
  if (reason.length < 3) throw new HttpError(400, 'Add a short reason so the next person understands.');
  if (reason.length > 1000) throw new HttpError(400, 'Keep the reason under 1,000 characters.');
  return prisma.$transaction(async (tx) => {
    const a = await tx.affiliate.findUnique({ where: { id: affiliateId } });
    if (!a) throw new HttpError(404, 'Affiliate not found.');
    if (action === 'ADD' && a.isBlacklisted) throw new HttpError(409, 'Already on the blacklist.');
    if (action === 'REMOVE' && !a.isBlacklisted) throw new HttpError(409, 'Not on the blacklist.');
    const event = await tx.blacklistEvent.create({ data: { affiliateId, action, reason, userId: user.id, userName: user.name } });
    await tx.affiliate.update({
      where: { id: affiliateId },
      data:
        action === 'ADD'
          ? { isBlacklisted: true, blacklistReason: reason, blacklistedAt: event.createdAt, blacklistedBy: user.name }
          : { isBlacklisted: false, blacklistReason: null, blacklistedAt: null, blacklistedBy: null },
    });
    await tx.auditLog.create({ data: { userId: user.id, action: `blacklist.${action.toLowerCase()}`, entity: 'affiliate', entityId: affiliateId, detail: { reason } } });
    return event;
  });
}
