import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Role } from '@prisma/client';
import { OPEN_USER, openAccess, SESSION_COOKIE, userFromToken, type SessionUser } from './auth';

/** For server components and pages. Redirects to /login when signed out. */
export async function pageUser(role: Role = 'MEMBER'): Promise<SessionUser> {
  const jar = await cookies();
  const user = await userFromToken(jar.get(SESSION_COOKIE)?.value);
  if (!user && openAccess()) return OPEN_USER;
  if (!user) redirect('/login');
  if (role === 'ADMIN' && user.role !== 'ADMIN') redirect('/affiliates?denied=1');
  return user;
}
