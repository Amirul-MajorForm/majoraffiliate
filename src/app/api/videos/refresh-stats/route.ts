import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { config } from '@/lib/config';
import { enqueueVideoCheck, kick } from '@/lib/jobs';
import { checkLimits, LimitError } from '@/lib/apify';

const Input = z.object({ clientId: z.string().min(1).optional(), campaignId: z.string().min(1).optional() }).refine((b) => !!b.clientId !== !!b.campaignId, 'Pick a client or a campaign.');
const COOLDOWN_MINUTES = 10;
const CHUNK = 20;

/**
 * Refresh views, likes and covers for every tracked video of a client or a campaign.
 * Queued, so it finishes in the background within a few minutes. Skips the hourly Apify cap
 * (a person asked for it) but still counts toward the monthly cap.
 */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  if (!config.apifyToken) throw new HttpError(503, 'TikTok lookups are off: no Apify token is set.');
  const b = Input.parse(await body(req));
  // Say so now if the scraper can't run, rather than queueing work that would be skipped.
  try {
    await checkLimits('stats');
  } catch (e) {
    if (e instanceof LimitError) throw new HttpError(429, `${e.message} Background jobs (under Admin) shows the numbers.`);
    throw e;
  }
  const scope = b.clientId ? `client:${b.clientId}` : `campaign:${b.campaignId}`;
  const since = new Date(Date.now() - COOLDOWN_MINUTES * 60e3);
  const recent = await prisma.auditLog.findFirst({ where: { action: 'videos.refresh_stats', entity: 'videos', entityId: scope, createdAt: { gte: since } } });
  if (recent) throw new HttpError(429, `Stats were refreshed a few minutes ago. You can refresh again after ${COOLDOWN_MINUTES} minutes.`);
  const where = b.clientId ? { campaign: { clientId: b.clientId } } : { campaignId: b.campaignId };
  const videos = await prisma.trackedVideo.findMany({ where: { ...where, state: { in: ['OK', 'PENDING'] } }, select: { id: true } });
  if (!videos.length) throw new HttpError(400, 'No live videos to refresh.');
  for (let i = 0; i < videos.length; i += CHUNK) await enqueueVideoCheck(videos.slice(i, i + CHUNK).map((v) => v.id), 'stats', user.id);
  await prisma.auditLog.create({ data: { userId: user.id, action: 'videos.refresh_stats', entity: 'videos', entityId: scope, detail: { videos: videos.length } } });
  kick();
  return json({ queued: videos.length });
});
