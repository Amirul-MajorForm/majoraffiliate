import { z } from 'zod';
import { body, handle, HttpError, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { formData } from '@/lib/forms';

type Ctx = { params: Promise<{ id: string }> };

/** Save the whole form. Client and campaign changes apply to answers that come in from now on. */
export const PUT = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  if (!(await prisma.form.findUnique({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Form not found.');
  const f = await prisma.form.update({ where: { id }, data: await formData(await body(req)) });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'form.update', entity: 'form', entityId: id } });
  return json({ id: f.id, token: f.token });
});

/** Stop or start taking answers. The link stays the same. */
export const PATCH = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { open } = z.object({ open: z.boolean() }).parse(await body(req));
  if (!(await prisma.form.findUnique({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Form not found.');
  await prisma.form.update({ where: { id }, data: { closedAt: open ? null : new Date() } });
  await prisma.auditLog.create({ data: { userId: user.id, action: open ? 'form.open' : 'form.close', entity: 'form', entityId: id } });
  return json({ ok: true });
});

/** Only forms with no answers can be deleted; the rest can be closed. */
export const DELETE = handle<Ctx>(async (req, ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const r = await prisma.form.deleteMany({ where: { id, responses: { none: {} } } });
  if (!r.count) throw new HttpError(409, 'This form has answers, so it cannot be deleted. Stop taking answers instead.');
  await prisma.auditLog.create({ data: { userId: user.id, action: 'form.delete', entity: 'form', entityId: id } });
  return json({ ok: true });
});
