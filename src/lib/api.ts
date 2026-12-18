import type { Role } from '@prisma/client';
import { hidePersonalWhenOpen, OPEN_USER, openAccess, SESSION_COOKIE, userFromToken, type SessionUser } from './auth';

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  return (fwd?.split(',')[0] ?? req.headers.get('x-real-ip') ?? 'local').trim();
}

/** Rejects cross-site writes: browsers send Origin on POST/PATCH/DELETE. */
export function checkOrigin(req: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  const origin = req.headers.get('origin');
  if (!origin) return; // non-browser clients (tests, curl) are still authenticated by cookie
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    if (new URL(origin).host !== host) throw new HttpError(403, 'Cross-site request blocked.');
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(403, 'Cross-site request blocked.');
  }
}

/** Every API route calls this first. Throws 401/403. */
export async function requireUser(req: Request, role: Role = 'MEMBER', opts: { signedIn?: boolean } = {}): Promise<SessionUser> {
  checkOrigin(req);
  const real = await userFromToken(readCookie(req, SESSION_COOKIE));
  if (!real && openAccess()) {
    if (opts.signedIn && hidePersonalWhenOpen()) throw new HttpError(403, 'Personal details are hidden while the app is open to anyone. Turn login back on to see them.');
    return OPEN_USER;
  }
  const user = real;
  if (!user) throw new HttpError(401, 'Sign in to continue.');
  if (role === 'ADMIN' && user.role !== 'ADMIN') throw new HttpError(403, 'Only admins can do this.');
  return user;
}

export function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

/** Wraps a route handler with consistent error responses. */
export function handle<C = unknown>(fn: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      if (e && typeof e === 'object' && 'issues' in e) return json({ error: 'Some fields are not valid.', issues: (e as { issues: unknown }).issues }, 400);
      console.error(e);
      return json({ error: 'Something went wrong on our side. Try again.' }, 500);
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Request body must be JSON.');
  }
}
