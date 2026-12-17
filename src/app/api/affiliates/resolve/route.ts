import { body, handle, json, requireUser } from '@/lib/api';
import { findByHandle, lookupProfile } from '@/lib/affiliates';
import { parseOrResolve } from '@/lib/resolve';
import { engagementRate } from '@/lib/metrics';
import { prisma } from '@/lib/db';

/** Preview: clean the input, check for duplicates, look the account up on TikTok. Saves nothing. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const b = await body<{ input?: string }>(req);
  const p = await parseOrResolve(String(b.input ?? ''));
  if (!p.ok) return json({ ok: false, error: p.error }, 400);
  const existing = await findByHandle(p.handle);
  if (existing) {
    return json({ ok: true, handle: p.handle, status: 'existing', existing: { id: existing.id, handle: existing.handle, displayName: existing.displayName, avatarUrl: existing.avatarUrl, followers: existing.followers, isBlacklisted: existing.isBlacklisted, blacklistReason: existing.blacklistReason } });
  }
  const r = await lookupProfile(p.handle, { trigger: 'add', userId: user.id, useCache: true });
  if (!r.ok) return json({ ok: true, handle: p.handle, status: 'lookup_failed', reason: r.reason, error: r.error });
  if (r.data.tiktokId) {
    const byId = await prisma.affiliate.findUnique({ where: { tiktokId: r.data.tiktokId } });
    if (byId) {
      return json({ ok: true, handle: r.data.handle, status: 'handle_changed', existing: { id: byId.id, handle: byId.handle, displayName: byId.displayName, avatarUrl: byId.avatarUrl, followers: byId.followers, isBlacklisted: byId.isBlacklisted, blacklistReason: byId.blacklistReason } });
    }
  }
  const er = engagementRate(r.data.followers, r.data.posts);
  return json({
    ok: true,
    handle: r.data.handle,
    status: 'new',
    profile: {
      handle: r.data.handle,
      displayName: r.data.displayName,
      avatarUrl: r.data.avatarUrl,
      followers: r.data.followers,
      tiktokId: r.data.tiktokId,
      privateAccount: r.data.privateAccount,
      engagementRate: er.rate,
      engagementSample: er.sample,
      posts: r.data.posts.length,
    },
  });
});
