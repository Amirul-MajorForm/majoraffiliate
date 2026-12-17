import type { Metadata } from 'next';
import { SetPasswordForm } from './SetPasswordForm';

export const metadata: Metadata = { title: 'Set password' };

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { token = '' } = await searchParams;
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div>
          <h1 style={{ fontSize: 18 }}>Choose a password</h1>
          <div className="muted small" style={{ marginTop: 4 }}>At least 10 characters. A short phrase is easier to remember than a jumble.</div>
        </div>
        {token ? <SetPasswordForm token={token} /> : <div className="notice error">This link is missing its token. Ask an admin for a new one.</div>}
      </div>
    </main>
  );
}
