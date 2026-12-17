import { body, clientIp, handle, json, checkOrigin } from '@/lib/api';
import { cookieHeader, login } from '@/lib/auth';

export const POST = handle(async (req) => {
  checkOrigin(req);
  const b = await body<{ email?: string; password?: string }>(req);
  const r = await login(String(b.email ?? ''), String(b.password ?? ''), clientIp(req));
  if (!r.ok) return json({ error: r.error }, r.status);
  return json({ ok: true, user: r.user }, 200, { 'set-cookie': cookieHeader(r.token, r.expiresAt) });
});
