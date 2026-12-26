import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/api';
import { formImageKey } from '@/lib/form-images';
import { FORM_IMAGE_ID } from '@/lib/forms-shared';
import { getStore } from '@/lib/storage';

type Ctx = { params: Promise<{ id: string }> };

/** Public: a question's photo, shown on forms anyone can open. Only reaches files saved for forms. */
export const GET = handle<Ctx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  const store = getStore();
  if (!store || !FORM_IMAGE_ID.test(id)) throw new HttpError(404, 'Not found.');
  return NextResponse.redirect(await store.signedUrl(formImageKey(id), 60 * 60), { status: 302, headers: { 'cache-control': 'private, max-age=3000' } });
});
