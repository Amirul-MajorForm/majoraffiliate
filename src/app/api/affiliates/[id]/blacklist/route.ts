import { z } from 'zod';
import { body, handle, json, requireUser } from '@/lib/api';
import { setBlacklist } from '@/lib/blacklist';

type Ctx = { params: Promise<{ id: string }> };
const B = z.object({ action: z.enum(['ADD', 'REMOVE']), reason: z.string().max(1000) });

/** Any team member may blacklist or un-blacklist, with a reason. Every change is logged. */
export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const b = B.parse(await body(req));
  const e = await setBlacklist(id, b.action, b.reason, user);
  return json({ ok: true, event: e });
});
