import { handle, json, readCookie, checkOrigin } from '@/lib/api';
import { SESSION_COOKIE, clearCookieHeader, destroySession } from '@/lib/auth';

export const POST = handle(async (req) => {
  checkOrigin(req);
  await destroySession(readCookie(req, SESSION_COOKIE));
  return json({ ok: true }, 200, { 'set-cookie': clearCookieHeader() });
});
