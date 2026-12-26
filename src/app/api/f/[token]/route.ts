import { body, checkOrigin, clientIp, handle, HttpError, json } from '@/lib/api';
import { prisma } from '@/lib/db';
import { submitForm } from '@/lib/forms';
import { enqueueVideoCheck, kick } from '@/lib/jobs';

type Ctx = { params: Promise<{ token: string }> };

/** Public: one answer to a form. No sign-in, so it accepts only this form's questions and returns nothing about our data. */
export const POST = handle<Ctx>(async (req, ctx) => {
  checkOrigin(req);
  const { token } = await ctx.params;
  if (Number(req.headers.get('content-length') ?? 0) > 100_000) throw new HttpError(413, 'That is too long to send.');
  const form = await prisma.form.findUnique({ where: { token } });
  if (!form) throw new HttpError(404, 'This form does not exist.');
  if (form.closedAt) throw new HttpError(410, 'This form is no longer taking answers.');
  const b = await body<{ answers?: unknown; website?: unknown }>(req);
  if (b?.website) return json({ ok: true }); // hidden field that only bots fill in
  const answers = b?.answers && typeof b.answers === 'object' && !Array.isArray(b.answers) ? (b.answers as Record<string, unknown>) : {};
  const r = await submitForm(form, answers, clientIp(req));
  if (!r.ok) throw new HttpError(r.status, r.error, r.errors ? { errors: r.errors } : undefined);
  if (r.newVideoIds.length) await enqueueVideoCheck(r.newVideoIds, 'add');
  kick();
  return json({ ok: true });
});
