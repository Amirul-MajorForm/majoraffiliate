import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { openAccess } from '@/lib/auth';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { avatarSrc } from '@/lib/avatar-src';
import { compact, dateTime, DASH } from '@/lib/format';
import { PERSONAL, type FormField, type SavedAnswer } from '@/lib/forms-shared';
import { profileUrl } from '@/lib/tiktok';
import { FormBuilder } from '../FormBuilder';
import { Approval, CopyFormLink, FormStatus } from '../FormActions';
import { clientOptions } from '../clients';

export const metadata: Metadata = { title: 'Form' };
const PAGE = 100;
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export default async function FormPage({ params, searchParams }: Props) {
  await pageUser();
  const { id } = await params;
  const sp = await searchParams;
  const f = await prisma.form.findUnique({ where: { id }, include: { client: true, campaign: true, _count: { select: { responses: true } } } });
  if (!f) notFound();
  const fields = f.fields as unknown as FormField[];
  const edit = sp.tab === 'edit';
  const pages = Math.max(1, Math.ceil(f._count.responses / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const responses = edit ? [] : await prisma.formResponse.findMany({
    where: { formId: id },
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * PAGE,
    take: PAGE,
    include: { recruitment: { select: { approval: true } }, affiliate: { select: { id: true, handle: true, displayName: true, avatarUrl: true, followers: true, isBlacklisted: true } } },
  });
  // Current questions first, then any that were removed but have answers. Personal questions stay on the profile.
  const cols = new Map(fields.filter((q) => q.kind !== 'handle' && !PERSONAL.includes(q.kind)).map((q) => [q.id, q.label]));
  const handleIds = new Set(fields.filter((q) => q.kind === 'handle').map((q) => q.id));
  for (const r of responses) for (const a of r.answers as unknown as SavedAnswer[]) if (!cols.has(a.id) && !handleIds.has(a.id)) cols.set(a.id, a.label);
  const personal = fields.some((q) => PERSONAL.includes(q.kind));

  return (
    <>
      <PageHeader title={f.title} crumbs={<Link href="/forms">Forms</Link>} sub={[f.client?.name ?? 'No client', f.campaign?.name, f.closedAt ? 'Closed' : 'Open'].filter(Boolean).join(' · ')}>
        <FormStatus id={f.id} open={!f.closedAt} responses={f._count.responses} />
        <a className="btn" href={`/f/${f.token}`} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />Open form</a>
        <CopyFormLink token={f.token} />
      </PageHeader>
      <div className="page">
        {openAccess() ? <div className="notice warn small">Login is off for the team app, so anyone with this form&apos;s address can also open the rest of the app, including personal details. Turn login on (Railway variable REQUIRE_LOGIN=true) before you share the link.</div> : null}
        <nav className="tabs" aria-label="Form sections">
          <Link href={`/forms/${id}`} aria-selected={!edit} role="tab">Answers<span>{f._count.responses}</span></Link>
          <Link href={`/forms/${id}?tab=edit`} aria-selected={edit} role="tab">Edit form</Link>
        </nav>
        {edit ? (
          <FormBuilder id={f.id} clients={await clientOptions()} initial={{ title: f.title, description: f.description ?? '', thankYou: f.thankYou ?? '', clientId: f.clientId ?? '', campaign: f.campaign?.name ?? '', fields }} />
        ) : (
          <>
            <section className="card table-wrap">
              <table className="t">
                <thead><tr><th className="sticky-col">Creator</th><th>TikTok profile</th><th>Sent</th><th>Decision</th><th className="num">Followers</th>{[...cols].map(([k, l]) => <th key={k} title={l}>{l.length > 40 ? `${l.slice(0, 40)}…` : l}</th>)}</tr></thead>
                <tbody>
                  {responses.length ? responses.map((r) => {
                    const by = new Map((r.answers as unknown as SavedAnswer[]).map((a) => [a.id, a.value]));
                    const a = r.affiliate;
                    return (
                      <tr key={r.id} className={a?.isBlacklisted ? 'row-bad' : undefined}>
                        <td className="sticky-col">{a ? (
                          <Link href={`/affiliates/${a.id}`} className="name-cell">
                            <Avatar src={avatarSrc(a)} name={a.displayName} handle={a.handle} size={28} />
                            <span>@{a.handle}<small style={a.isBlacklisted ? { color: 'var(--bad)' } : undefined}>{a.isBlacklisted ? 'Blacklisted, not added to the campaign' : a.displayName || DASH}</small></span>
                          </Link>
                        ) : `@${r.handle}`}</td>
                        <td><a href={profileUrl(a?.handle ?? r.handle)} target="_blank" rel="noopener noreferrer">{profileUrl(a?.handle ?? r.handle)}</a></td>
                        <td>{dateTime(r.createdAt)}</td>
                        <td>{r.recruitment ? <Approval responseId={r.id} value={r.recruitment.approval} /> : DASH}</td>
                        <td className="num">{compact(a?.followers)}</td>
                        {[...cols.keys()].map((k) => { const v = by.get(k); return <td key={k} className="wrapcell" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{v ? (Array.isArray(v) ? v.join(', ') : v) : DASH}</td>; })}
                      </tr>
                    );
                  }) : <tr><td colSpan={5 + cols.size} className="muted">No answers yet. Copy the link and share it.</td></tr>}
                </tbody>
              </table>
            </section>
            {pages > 1 ? <div className="row small">{page > 1 ? <Link className="btn sm" href={`/forms/${id}?page=${page - 1}`}>Newer</Link> : null}<span className="muted">Page {page} of {pages}</span>{page < pages ? <Link className="btn sm" href={`/forms/${id}?page=${page + 1}`}>Older</Link> : null}</div> : null}
            {personal ? <p className="help" style={{ margin: 0 }}>Names, WhatsApp numbers and addresses are on each creator&apos;s profile, not in this table.</p> : null}
          </>
        )}
      </div>
    </>
  );
}
