import { prisma } from '@/lib/db';
import { createSession, hashPassword, SESSION_COOKIE } from '@/lib/auth';

/** Empties every table in the test database (never runs elsewhere: see scripts/test-db.mjs). */
export async function resetDb() {
  const name = new URL(process.env.DATABASE_URL ?? "postgresql://x/x").pathname;
  if (!name.endsWith("_test")) throw new Error("Refusing to reset a database whose name does not end in _test");
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length) await prisma.$executeRawUnsafe(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

let n = 0;
export async function makeUser(role: 'ADMIN' | 'MEMBER' = 'MEMBER', password = 'correct horse battery') {
  n++;
  const user = await prisma.user.create({ data: { email: `user${n}-${Date.now()}@example.test`, name: `Test ${role.toLowerCase()} ${n}`, role, passwordHash: await hashPassword(password) } });
  const { token } = await createSession(user.id);
  return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, cookie: `${SESSION_COOKIE}=${token}`, password };
}

export function req(path: string, opts: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`http://localhost:3000${path}`, { method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
}

export const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

export async function makeAffiliate(handle: string, extra: Record<string, unknown> = {}) {
  return prisma.affiliate.create({ data: { handle, handles: { create: { handle } }, ...extra } });
}
