import type { Metadata } from 'next';
import Link from 'next/link';
import type { EngagementStatus, Prisma } from '@prisma/client';
import { OPEN_USER } from '@/lib/auth';
import { avatarSrc } from '@/lib/avatar-src';
import { prisma } from '@/lib/db';
import { dateTime, STATUS_LABEL } from '@/lib/format';
import type { FormField, SavedAnswer } from '@/lib/forms-shared';
import { pageUser } from '@/lib/session';
import { PageHeader } from '@/components/Shell';
import { ResponseFilters, type RF } from './ResponseFilters';
import { ResponsesTable, type ResponseRow } from './ResponsesTable';

export const metadata: Metadata = { title: 'Responses' };
const PAGE = 100;

/** Every form answer in one table, with each question as a column, and sending creators on to the client. */
export default async function ResponsesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await pageUser();
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string).trim().slice(0, 100) : '');
  const f: RF = { q: get('q').replace(/^@/, ''), client: get('client'), form: get('form'), answer: get('answer'), progress: get('progress') in STATUS_LABEL ? get('progress') : '' };
  // Many people's contact details at once, so only for an admin who has really signed in.
  const showPersonal = user.role === 'ADMIN' && user.id !== OPEN_USER.id;

  const and: Prisma.FormResponseWhereInput[] = [];
  if (f.q) and.push({ handle: { contains: f.q, mode: 'insensitive' } });
  if (f.form) and.push({ formId: f.form });
  if (f.client) and.push({ OR: [{ engagement: { campaign: { clientId: f.client } } }, { engagementId: null, form: { clientId: f.client } }] });
  if (f.progress) and.push({ engagement: { status: f.progress as EngagementStatus } });
  if (f.answer === 'unsent') and.push({ OR: [{ engagementId: null }, { engagement: { clientSharedAt: null, clientDecision: null } }] });
  if (f.answer === 'waiting') and.push({ engagement: { clientSharedAt: { not: null }, clientDecision: null } });
  if (f.answer === 'yes') and.push({ engagement: { clientDecision: 'APPROVED' } });
  if (f.answer === 'no') and.push({ engagement: { clientDecision: 'NOT_APPROVED' } });
  const where = { AND: and };

  const [total, clients, forms, campaigns] = await Promise.all([
    prisma.formResponse.count({ where }),
    prisma.client.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.form.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, title: true } }),
    prisma.campaign.findMany({ orderBy: [{ client: { name: 'asc' } }, { createdAt: 'desc' }], select: { id: true, name: true, client: { select: { name: true } } } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(get('page'))) || 1));
  const found = await prisma.formResponse.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * PAGE,
    take: PAGE,
    include: {
      form: { select: { id: true, title: true, fields: true, client: { select: { id: true, name: true } } } },
      affiliate: { select: { id: true, handle: true, displayName: true, avatarUrl: true, followers: true, isBlacklisted: true } },
      recruitment: { select: { approval: true, sourceKey: true } },
      engagement: { include: { campaign: { select: { id: true, name: true, client: { select: { id: true, name: true } } } } } },
    },
  });
  const contacts = new Map(
    showPersonal && found.length
      ? (await prisma.restrictedContact.findMany({ where: { sourceKey: { in: found.flatMap((r) => (r.recruitment ? [r.recruitment.sourceKey] : [])) } } })).map((c) => [c.sourceKey, c])
      : [],
  );
  if (contacts.size) await prisma.auditLog.create({ data: { userId: user.id, action: 'contacts.view', entity: 'responses', detail: { count: contacts.size } } });

  // The same question on two forms shares one column.
  const columns = new Map<string, string>();
  const rows: ResponseRow[] = found.map((r) => {
    const handleIds = new Set((r.form.fields as unknown as FormField[]).filter((q) => q.kind === 'handle').map((q) => q.id));
    const answers: Record<string, string> = {};
    for (const a of r.answers as unknown as SavedAnswer[]) {
      if (handleIds.has(a.id)) continue;
      const key = a.label.trim().toLowerCase();
      if (!columns.has(key)) columns.set(key, a.label);
      const v = Array.isArray(a.value) ? a.value.join(', ') : a.value;
      answers[key] = answers[key] ? `${answers[key]}\n${v}` : v;
    }
    const c = r.recruitment ? contacts.get(r.recruitment.sourceKey) : undefined;
    const e = r.engagement;
    const a = r.affiliate;
    return {
      id: r.id, handle: a?.handle ?? r.handle, sent: dateTime(r.createdAt), form: { id: r.form.id, title: r.form.title },
      client: e?.campaign.client ?? r.form.client, campaign: e ? { id: e.campaign.id, name: e.campaign.name } : null,
      affiliate: a && { id: a.id, name: a.displayName, avatar: avatarSrc(a), followers: a.followers == null ? null : Number(a.followers), blacklisted: a.isBlacklisted },
      approval: r.recruitment ? r.recruitment.approval ?? 'PENDING' : null,
      engagement: e && { id: e.id, status: e.status, clientSharedAt: e.clientSharedAt?.toISOString() ?? null, clientDecision: e.clientDecision, clientNote: e.clientNote },
      contact: c ? { realName: c.realName, whatsapp: c.whatsapp, address: c.address } : null,
      answers,
    };
  });
  const href = (n: number) => `/responses?${new URLSearchParams([...Object.entries(f).filter(([, v]) => v), ['page', String(n)]])}`;
  return (
    <>
      <PageHeader title="Responses" sub={`${total} form response${total === 1 ? '' : 's'}`}><Link className="btn" href="/forms">Forms</Link></PageHeader>
      <div className="page">
        <ResponseFilters f={f} clients={clients} forms={forms.map((x) => ({ id: x.id, name: x.title }))} />
        <ResponsesTable rows={rows} columns={[...columns].map(([key, label]) => ({ key, label }))} showPersonal={showPersonal} campaigns={campaigns.map((c) => ({ id: c.id, name: c.name, client: c.client.name }))} />
        {pages > 1 ? <div className="row small">{page > 1 ? <Link className="btn sm" href={href(page - 1)}>Newer</Link> : null}<span className="muted">Page {page} of {pages}</span>{page < pages ? <Link className="btn sm" href={href(page + 1)}>Older</Link> : null}</div> : null}
        {showPersonal ? null : <p className="help" style={{ margin: 0 }}>Names, WhatsApp numbers and addresses show here only for signed-in admins.</p>}
      </div>
    </>
  );
}
