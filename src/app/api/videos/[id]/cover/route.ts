import { NextResponse } from 'next/server';
import { handle, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { getStore } from '@/lib/storage';

type Ctx = { params: Promise<{ id: string }> };

/** The saved cover image: a signed link to the private bucket, cached briefly by the browser. */
export const GET = handle<Ctx>(async (req, ctx) => {
  await requireUser(req);
  const { id } = await ctx.params;
  const v = await prisma.trackedVideo.findUnique({ where: { id }, select: { coverKey: true, coverUrl: true } });
  if (!v) throw new HttpError(404, 'Video not found.');
  const store = getStore();
  const url = v.coverKey && store ? await store.signedUrl(v.coverKey, 60 * 60) : v.coverUrl;
  if (!url) throw new HttpError(404, 'No cover for this video.');
  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'private, max-age=3000' } });
});
