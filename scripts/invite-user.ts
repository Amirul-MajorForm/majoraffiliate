// Creates a user (or a fresh link for an existing one) and prints a one-time link to set a password.
// Usage: npm run user:invite -- someone@company.com "Full Name" admin
import { prisma } from '../src/lib/db';
import { issueUserToken } from '../src/lib/auth';

async function main() {
  const [emailRaw, name = '', roleRaw = 'member'] = process.argv.slice(2);
  const email = (emailRaw ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error('Usage: npm run user:invite -- someone@company.com "Full Name" [admin|member]');
    process.exit(1);
  }
  const role = roleRaw.toLowerCase() === 'admin' ? 'ADMIN' : 'MEMBER';
  const existing = await prisma.user.findUnique({ where: { email } });
  const user = existing ?? (await prisma.user.create({ data: { email, name: name.trim() || email.split('@')[0], role } }));
  if (existing && role === 'ADMIN' && existing.role !== 'ADMIN') await prisma.user.update({ where: { id: existing.id }, data: { role } });
  const { url } = await issueUserToken(user.id, existing?.passwordHash ? 'RESET' : 'INVITE');
  console.log(`\n${existing ? 'Existing user' : 'Created'} ${email} (${role === 'ADMIN' ? 'admin' : 'member'}).`);
  console.log(`Open this link to set a password. It works once.\n\n  ${url}\n`);
}

main().finally(() => prisma.$disconnect());
