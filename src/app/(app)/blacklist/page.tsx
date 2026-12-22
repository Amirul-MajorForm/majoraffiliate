import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { Avatar } from '@/components/Avatar';
import { avatarSrc } from '@/lib/avatar-src';
import { compact, date, dateTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Blacklist' };

export default async function BlacklistPage() {
  await pageUser();
  const [rows, events] = await Promise.all([
    prisma.affiliate.findMany({
      where: { isBlacklisted: true },
      orderBy: { blacklistedAt: 'desc' },
      select: { id: true, handle: true, displayName: true, avatarUrl: true, followers: true, blacklistReason: true, blacklistedAt: true, blacklistedBy: true, _count: { select: { engagements: true } } },
    }),
    prisma.blacklistEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 30, include: { affiliate: { select: { id: true, handle: true } } } }),
  ]);
  return (
    <>
      <PageHeader title="Blacklist" sub={`${rows.length} creator${rows.length === 1 ? '' : 's'} · applies to every client`} />
      <div className="page">
        <div className="notice info">Blacklisted creators are hidden from the directory and flagged before anyone adds them to a campaign. Not approved on a recruitment form is a separate, per-drive decision and does not put anyone here.</div>
        <section className="card table-wrap">
          <table className="t">
            <thead><tr><th className="sticky-col">Creator</th><th>Reason</th><th>Decided by</th><th>Date</th><th className="num">Past campaigns</th></tr></thead>
            <tbody>
              {rows.length ? rows.map((a) => (
                <tr key={a.id}>
                  <td className="sticky-col"><Link href={`/affiliates/${a.id}?tab=notes`} className="name-cell"><Avatar src={avatarSrc(a)} name={a.displayName} handle={a.handle} size={28} /><span><span style={{ display: 'block' }}>@{a.handle}</span><small>{compact(a.followers)} followers</small></span></Link></td>
                  <td className="wrapcell" style={{ minWidth: 260 }}>{a.blacklistReason}</td>
                  <td>{a.blacklistedBy}</td>
                  <td>{date(a.blacklistedAt)}</td>
                  <td className="num">{a._count.engagements}</td>
                </tr>
              )) : <tr><td colSpan={5} className="muted">Nobody is blacklisted.</td></tr>}
            </tbody>
          </table>
        </section>
        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ fontSize: 14 }}>Recent decisions</h3>
          {events.length ? (
            <ul className="timeline">
              {events.map((e) => (
                <li key={e.id}>
                  <span className="dot" style={{ background: e.action === 'ADD' ? 'var(--bad)' : 'var(--good)' }} />
                  <div>
                    <div><Link href={`/affiliates/${e.affiliate.id}?tab=notes`} style={{ fontWeight: 600 }}>@{e.affiliate.handle}</Link> {e.action === 'ADD' ? 'blacklisted' : 'removed from blacklist'}</div>
                    <div className="small">{e.reason}</div>
                    <div className="xs muted">{e.userName} · {dateTime(e.createdAt)}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : <div className="muted small">No decisions yet.</div>}
        </section>
      </div>
    </>
  );
}
