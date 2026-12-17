import { body, handle, json, checkOrigin, clientIp } from '@/lib/api';
import { consumeUserToken, isThrottled, recordAttempt } from '@/lib/auth';

export const POST = handle(async (req) => {
  checkOrigin(req);
  const ip = clientIp(req);
  if (await isThrottled('token', ip)) return json({ error: 'Too many attempts. Wait 15 minutes.' }, 429);
  const b = await body<{ token?: string; password?: string }>(req);
  const r = await consumeUserToken(String(b.token ?? ''), String(b.password ?? ''));
  if (!r.ok) {
    if (/expired/.test(r.error)) await recordAttempt('token', ip, false);
    return json({ error: r.error }, 400);
  }
  return json({ ok: true });
});
