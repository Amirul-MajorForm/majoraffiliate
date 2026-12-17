import { z } from 'zod';
import { body, handle, json, requireUser, HttpError } from '@/lib/api';
import { OPEN_USER } from '@/lib/auth';
import { setBlacklist } from '@/lib/blacklist';

type Ctx = { params: Promise<{ id: string }> };
const B = z.object({ action: z.enum(['ADD', 'REMOVE']), reason: z.string().max(1000), by: z.string().trim().max(80).optional() });

/** Any team member may blacklist or un-blacklist, with a reason. Every change is logged. */
export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = B.parse(await body(req));
  // With login off there is no account to record, so the person types their name.
  if (user.id === OPEN_USER.id && !b.by) throw new HttpError(400, 'Add your name so the team knows who decided.');
  const e = await setBlacklist(id, b.action, b.reason, user.id === OPEN_USER.id ? { ...user, name: b.by! } : user);
  return json({ ok: true, event: e });
});
