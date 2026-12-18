import { z } from 'zod';
import { body, handle, json, requireUser } from '@/lib/api';
import { moveImportToClient } from '@/lib/import-move';

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ client: z.string().trim().min(1).max(200) });

/** Move an applied import to another client (for an import made under the wrong client). */
export const POST = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req, 'ADMIN');
  const { id } = await ctx.params;
  const { client } = Body.parse(await body(req));
  return json({ summary: await moveImportToClient(id, client, user.id) });
});
