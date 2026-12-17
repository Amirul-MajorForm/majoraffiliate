import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { OPEN_USER } from '@/lib/auth';
import { PageHeader } from '@/components/Shell';
import { Users } from './Users';

export const metadata: Metadata = { title: 'Team & access' };

export default async function UsersPage() {
  const me = await pageUser('ADMIN');
  const users = await prisma.user.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }], select: { id: true, name: true, email: true, role: true, active: true, passwordHash: true, createdAt: true, sessions: { orderBy: { lastSeenAt: 'desc' }, take: 1, select: { lastSeenAt: true } } } });
  return (
    <>
      <PageHeader title="Team & access" sub="Invite people with their own login. There is no shared password." />
      <div className="page">
        {me.id === OPEN_USER.id ? <div className="notice warn">Login is off, so anyone with the link can use the app. Accounts here only matter once REQUIRE_LOGIN=true is set on the server.</div> : null}
        <Users
          meId={me.id}
          users={users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, hasPassword: !!u.passwordHash, lastSeen: u.sessions[0]?.lastSeenAt.toISOString() ?? null }))}
        />
        <section className="card pad small" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3 style={{ fontSize: 14 }}>What each role can do</h3>
          <div><span className="pill t-accent">Member</span> Browse and edit creators, track campaigns and videos, blacklist or un-blacklist with a reason.</div>
          <div><span className="pill t-info">Admin</span> Everything a member can do, plus invite and remove people, run workbook imports, and see personal details from forms.</div>
        </section>
      </div>
    </>
  );
}
