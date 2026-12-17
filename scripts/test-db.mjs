// Prepares the test database: applies every migration to TEST_DATABASE_URL.
// Refuses to run against a database whose name does not end in "_test", so it can never touch real data.
import { execSync } from 'node:child_process';

const url = process.env.TEST_DATABASE_URL || 'postgresql://app:app@localhost:5432/majoraffiliate_test';
const name = new URL(url).pathname.replace(/^\//, '');
if (!name.endsWith('_test')) {
  console.error(`Refusing to prepare "${name}": the test database name must end in _test.`);
  process.exit(1);
}
execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
