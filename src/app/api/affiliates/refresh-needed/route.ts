import { handle, json, requireUser, HttpError } from '@/lib/api';
import { queueAllNeedingRefresh } from '@/lib/affiliates';
import { kick } from '@/lib/jobs';
import { config } from '@/lib/config';
import { prisma } from '@/lib/db';

/** Put every profile that still needs a lookup at the front of the queue. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  if (!config.apifyToken) throw new HttpError(503, 'TikTok lookups are off: add APIFY_TOKEN in Railway first.');
  const queued = await queueAllNeedingRefresh();
  await prisma.auditLog.create({ data: { userId: user.id, action: 'affiliate.refresh_all', entity: 'affiliate', entityId: 'all', detail: { queued } } });
  kick();
  return json({ queued, perHour: config.maxRunsPerHour });
});
