import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { openAccess, SESSION_COOKIE, userFromToken } from '@/lib/auth';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
  const next = sp.next && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : '/affiliates';
  if (user || openAccess()) redirect(next);
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div className="row" style={{ gap: 10 }}>
          <span className="sb-mark">M</span>
          <div>
            <h1 style={{ fontSize: 18 }}>MajorForm Affiliates</h1>
            <div className="muted small">Sign in with your team account.</div>
          </div>
        </div>
        <LoginForm next={next} done={sp.done === '1'} />
        <p className="help" style={{ margin: 0 }}>No account, or forgot your password? Ask an admin for an invite or a reset link.</p>
      </div>
    </main>
  );
}
