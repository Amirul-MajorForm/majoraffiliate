import { NextResponse } from 'next/server';
import { handle, HttpError, requireUser } from '@/lib/api';
import { prisma } from '@/lib/db';
import { shareCanSeeCreator } from '@/lib/portal';
import { getStore } from '@/lib/storage';

type Ctx = { params: Promise<{ id: string }> };

/** The profile photo: our saved copy when there is one, else TikTok's link (which may have expired). */
export const GET = handle<Ctx>(async (req, ctx) => {
  const { id } = await ctx.params;
  // A client's link (?s=<token>) may open the photos of creators sent to that client, nothing else.
  const share = new URL(req.url).searchParams.get('s');
  if (share) {
    if (!(await shareCanSeeCreator(share, id))) throw new HttpError(404, 'Not found.');
  } else await requireUser(req);
  const a = await prisma.affiliate.findUnique({ where: { id }, select: { avatarKey: true, avatarUrl: true } });
  if (!a) throw new HttpError(404, 'Not found.');
  const store = getStore();
  const url = a.avatarKey && store ? await store.signedUrl(a.avatarKey, 60 * 60) : a.avatarUrl;
  if (!url) throw new HttpError(404, 'No photo.');
  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'private, max-age=3000' } });
});
