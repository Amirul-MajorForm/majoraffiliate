import { body, handle, json, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { formData } from '@/lib/forms';
import { newShareToken } from '@/lib/portal';

/** New sign-up form. Any team member can make one. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const data = await formData(await body(req));
  const f = await prisma.form.create({ data: { ...data, token: newShareToken(), createdById: user.id } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'form.create', entity: 'form', entityId: f.id, detail: { title: f.title } } });
  return json({ id: f.id, token: f.token }, 201);
});
