import { z } from 'zod';
import { body, handle, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { kick } from '@/lib/jobs';

const Input = z.object({ action: z.enum(['retry-downloads', 'redownload-all', 'run-now']) });

/** Admin controls on Background jobs. */
export const POST = handle(async (req) => {
  const user = await requireUser(req, 'ADMIN');
  const { action } = Input.parse(await body(req));
  let count = 0;
  if (action === 'retry-downloads') {
    // Client videos with no saved copy get a fresh set of tries.
    count = (await prisma.trackedVideo.updateMany({ where: { campaignId: { not: null }, state: 'OK', fileKey: null }, data: { fileAttempts: 0, fileError: null } })).count;
  } else if (action === 'redownload-all') {
    // Every live client video is downloaded again. The saved copy keeps playing until the new one replaces it.
    count = (await prisma.trackedVideo.updateMany({ where: { campaignId: { not: null }, state: 'OK' }, data: { fileRefetch: true, fileAttempts: 0, fileError: null } })).count;
  }
  await prisma.auditLog.create({ data: { userId: user.id, action: `jobs.${action}`, entity: 'jobs', detail: { videos: count } } });
  kick();
  return json({ ok: true, count });
});
