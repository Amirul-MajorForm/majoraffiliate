import { NextResponse } from 'next/server';
import { handle, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { getStore } from '@/lib/storage';
import { shareCanSee } from '@/lib/portal';

type Ctx = { params: Promise<{ id: string }> };

/** The saved cover image: a signed link to the private bucket, cached briefly by the browser. */
export const GET = handle<Ctx>(async (req, ctx) => {
  const { id } = await ctx.params;
  // A client's read-only link (?s=<token>) may open the videos of its own client, nothing else.
  const share = new URL(req.url).searchParams.get('s');
  if (share) {
    if (!(await shareCanSee(share, id))) throw new HttpError(404, 'Video not found.');
  } else await requireUser(req);
  const v = await prisma.trackedVideo.findUnique({ where: { id }, select: { coverKey: true, coverUrl: true } });
  if (!v) throw new HttpError(404, 'Video not found.');
  const store = getStore();
  const url = v.coverKey && store ? await store.signedUrl(v.coverKey, 60 * 60) : v.coverUrl;
  if (!url) throw new HttpError(404, 'No cover for this video.');
  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'private, max-age=3000' } });
});
