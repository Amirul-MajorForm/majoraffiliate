import { NextResponse } from 'next/server';
import { handle, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { getStore } from '@/lib/storage';

type Ctx = { params: Promise<{ id: string }> };

/** Play the saved copy: a short-lived signed link to the private bucket. */
export const GET = handle<Ctx>(async (req, ctx) => {
  await requireUser(req);
  const { id } = await ctx.params;
  const v = await prisma.trackedVideo.findUnique({ where: { id }, select: { fileKey: true } });
  if (!v?.fileKey) throw new HttpError(404, 'No saved copy of this video yet.');
  const store = getStore();
  if (!store) throw new HttpError(503, 'Video storage is not set up.');
  const url = await store.signedUrl(v.fileKey, 15 * 60);
  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'private, no-store' } });
});
