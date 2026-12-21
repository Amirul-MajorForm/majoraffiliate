import { NextResponse } from 'next/server';
import { handle, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { getStore } from '@/lib/storage';
import { shareCanSee } from '@/lib/portal';

type Ctx = { params: Promise<{ id: string }> };

/** Play the saved copy: a short-lived signed link to the private bucket. */
export const GET = handle<Ctx>(async (req, ctx) => {
  const { id } = await ctx.params;
  // A client's read-only link (?s=<token>) may open the videos of its own client, nothing else.
  const share = new URL(req.url).searchParams.get('s');
  if (share) {
    if (!(await shareCanSee(share, id))) throw new HttpError(404, 'Video not found.');
  } else await requireUser(req);
  const v = await prisma.trackedVideo.findUnique({ where: { id }, select: { fileKey: true } });
  if (!v?.fileKey) throw new HttpError(404, 'No saved copy of this video yet.');
  const store = getStore();
  if (!store) throw new HttpError(503, 'Video storage is not set up.');
  const url = await store.signedUrl(v.fileKey, 15 * 60);
  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'private, no-store' } });
});
