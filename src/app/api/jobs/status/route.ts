import { handle, json, requireUser } from '@/lib/api';
import { jobStatus } from '@/lib/job-status';

export const GET = handle(async (req) => {
  await requireUser(req, 'ADMIN');
  return json(await jobStatus());
});
