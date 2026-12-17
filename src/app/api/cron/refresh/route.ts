import { timingSafeEqual } from 'node:crypto';
import { handle, json, HttpError } from '@/lib/api';
import { tick } from '@/lib/jobs';

/** For an external scheduler (e.g. Railway cron). Needs header x-cron-secret = CRON_SECRET. */
export const POST = handle(async (req) => {
  const secret = process.env.CRON_SECRET ?? '';
  const got = req.headers.get('x-cron-secret') ?? '';
  const ok = secret.length >= 16 && got.length === secret.length && timingSafeEqual(Buffer.from(got), Buffer.from(secret));
  if (!ok) throw new HttpError(401, 'Not allowed.');
  await tick();
  return json({ ok: true });
});
