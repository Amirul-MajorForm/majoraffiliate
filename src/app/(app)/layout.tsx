import { pageUser } from '@/lib/session';
import { prisma } from '@/lib/db';
import { Shell } from '@/components/Shell';
import { OPEN_USER } from '@/lib/auth';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await pageUser();
  const [affiliates, preferred, blacklist] = await Promise.all([
    prisma.affiliate.count({ where: { isBlacklisted: false } }),
    prisma.affiliate.count({ where: { isBlacklisted: false, preferredAt: { not: null } } }),
    prisma.affiliate.count({ where: { isBlacklisted: true } }),
  ]);
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role }} counts={{ affiliates, preferred, blacklist }} open={user.id === OPEN_USER.id}>
      {children}
    </Shell>
  );
}
