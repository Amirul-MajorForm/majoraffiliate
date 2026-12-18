import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { Role, User } from '@prisma/client';
import { prisma } from './db';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const SESSION_COOKIE = 'mf_session';
export const SESSION_DAYS = 14;
export const MIN_PASSWORD = 10;

export type SessionUser = Pick<User, 'id' | 'email' | 'name' | 'role'>;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, n, r, p, saltB64, keyB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const key = Buffer.from(keyB64, 'base64');
  const got = await scrypt(pw, Buffer.from(saltB64, 'base64'), key.length, { N: +n, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return got.length === key.length && timingSafeEqual(got, key);
}

export function passwordProblem(pw: string): string | null {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 200) return 'That password is too long.';
  return null;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
  await prisma.session.create({ data: { id: sha256(token), userId, expiresAt } });
  return { token, expiresAt };
}

export async function userFromToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token || token.length > 100) return null;
  const s = await prisma.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!s || s.expiresAt < new Date() || !s.user.active) return null;
  // Slide the session at most once an hour
  if (Date.now() - s.lastSeenAt.getTime() > 3600e3) {
    await prisma.session.update({
      where: { id: s.id },
      data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) },
    });
  }
  const { id, email, name, role } = s.user;
  return { id, email, name, role };
}

export async function destroySession(token: string | undefined | null) {
  if (!token) return;
  await prisma.session.deleteMany({ where: { id: sha256(token) } });
}

export function cookieHeader(token: string, expiresAt: Date): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}

export function clearCookieHeader(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

// ---- Login throttling ----
export const THROTTLE = { windowMs: 15 * 60e3, maxPerEmail: 5, maxPerIp: 20 };

export async function isThrottled(email: string, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - THROTTLE.windowMs);
  const [byEmail, byIp] = await Promise.all([
    prisma.loginAttempt.count({ where: { key: `email:${email}`, success: false, createdAt: { gte: since } } }),
    prisma.loginAttempt.count({ where: { key: `ip:${ip}`, success: false, createdAt: { gte: since } } }),
  ]);
  return byEmail >= THROTTLE.maxPerEmail || byIp >= THROTTLE.maxPerIp;
}

export async function recordAttempt(email: string, ip: string, success: boolean) {
  await prisma.loginAttempt.createMany({
    data: [
      { key: `email:${email}`, success },
      { key: `ip:${ip}`, success },
    ],
  });
  if (success) {
    // A successful login clears earlier failures for this email
    await prisma.loginAttempt.deleteMany({ where: { key: `email:${email}`, success: false } });
  }
}

/** Full login check. Same message for unknown email and wrong password. */
export async function login(emailRaw: string, password: string, ip: string): Promise<
  { ok: true; user: SessionUser; token: string; expiresAt: Date } | { ok: false; status: number; error: string }
> {
  const email = String(emailRaw ?? '').trim().toLowerCase();
  if (!email || !password) return { ok: false, status: 400, error: 'Enter your email and password.' };
  if (await isThrottled(email, ip)) {
    return { ok: false, status: 429, error: 'Too many failed attempts. Wait 15 minutes or ask an admin to reset your password.' };
  }
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = !!user && user.active && (await verifyPassword(password, user.passwordHash));
  await recordAttempt(email, ip, ok);
  if (!ok || !user) return { ok: false, status: 401, error: 'Email or password is wrong.' };
  const { token, expiresAt } = await createSession(user.id);
  return { ok: true, user: { id: user.id, email: user.email, name: user.name, role: user.role }, token, expiresAt };
}

// ---- Invite and reset tokens ----
export async function issueUserToken(userId: string, kind: 'INVITE' | 'RESET', createdById?: string) {
  const token = newToken();
  const hours = kind === 'INVITE' ? 72 : 24;
  await prisma.userToken.updateMany({ where: { userId, kind, usedAt: null }, data: { usedAt: new Date() } });
  await prisma.userToken.create({
    data: { id: sha256(token), kind, userId, createdById, expiresAt: new Date(Date.now() + hours * 3600e3) },
  });
  const base = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return { token, url: `${base}/set-password?token=${token}` };
}

export async function consumeUserToken(token: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const problem = passwordProblem(password);
  if (problem) return { ok: false, error: problem };
  const t = await prisma.userToken.findUnique({ where: { id: sha256(token ?? '') } });
  if (!t || t.usedAt || t.expiresAt < new Date()) return { ok: false, error: 'This link has expired. Ask an admin for a new one.' };
  const hash = await hashPassword(password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: t.userId }, data: { passwordHash: hash, active: true } }),
    prisma.userToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
    prisma.session.deleteMany({ where: { userId: t.userId } }),
  ]);
  return { ok: true };
}

export function hasRole(user: SessionUser | null, role: Role): boolean {
  if (!user) return false;
  return role === 'MEMBER' ? true : user.role === 'ADMIN';
}

// ---- Open access ----
// Login is off unless REQUIRE_LOGIN=true. While it is off, every visitor acts as an admin named
// "Team". Personal details (names, WhatsApp numbers, addresses) are shown too, on the profile page only,
// unless HIDE_PERSONAL_DETAILS_WHEN_OPEN=true.
export function openAccess(): boolean {
  return process.env.REQUIRE_LOGIN !== 'true';
}
/** Lock personal details while login is off (the owner chose to show them; this switches that back). */
export function hidePersonalWhenOpen(): boolean {
  return process.env.HIDE_PERSONAL_DETAILS_WHEN_OPEN === 'true';
}
export const OPEN_USER: SessionUser = { id: 'open-access', email: '', name: 'Team', role: 'ADMIN' };
