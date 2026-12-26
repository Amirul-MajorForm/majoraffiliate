'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/components/client-fetch';
import { Avatar } from '@/components/Avatar';
import { ClientAnswer, type ClientFields, type SendResult } from '@/components/ClientReview';
import { compact, DASH } from '@/lib/format';
import { profileUrl } from '@/lib/tiktok';
import { whatsappLink } from '@/lib/whatsapp';
import { EngagementRowActions } from '../affiliates/[id]/ProfileClient';
import { Approval } from '../forms/FormActions';

export type ResponseRow = {
  id: string;
  handle: string;
  sent: string;
  form: { id: string; title: string };
  client: { id: string; name: string } | null;
  campaign: { id: string; name: string } | null;
  affiliate: { id: string; name: string | null; avatar: string | null; followers: number | null; blacklisted: boolean } | null;
  approval: string | null; // null when there is no sign-up record to decide on
  engagement: ({ id: string; status: string } & ClientFields) | null;
  contact: { realName: string | null; whatsapp: string | null; address: string | null } | null;
  answers: Record<string, string>;
};
type Campaign = { id: string; name: string; client: string };

export function ResponsesTable({ rows, columns, showPersonal, campaigns }: { rows: ResponseRow[]; columns: { key: string; label: string }[]; showPersonal: boolean; campaigns: Campaign[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<(SendResult & { share: boolean }) | null>(null);
  const chosen = picked.filter((id) => rows.some((r) => r.id === id)); // filters may have hidden some
  const all = rows.length > 0 && chosen.length === rows.length;

  async function send(share: boolean) {
    if (!share && !confirm('Take the selected creators off the client\'s page?')) return;
    setBusy(true); setErr(''); setResult(null);
    try {
      const r = await api<SendResult>('/api/client-review', { body: { share, responseIds: chosen, campaignId: share ? campaignId || null : null } });
      setResult({ ...r, share }); setPicked([]);
      router.refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <>
      <div className="card pad row wrap" style={{ gap: 8 }}>
        <strong className="small">{chosen.length ? `${chosen.length} selected` : 'Tick creators to send them to the client'}</strong>
        <span className="grow" />
        <select className="select" style={{ maxWidth: 260 }} aria-label="Campaign" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
          <option value="">Use each response&apos;s own campaign</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.client}: {c.name}</option>)}
        </select>
        <button className="btn pri" disabled={busy || !chosen.length} onClick={() => send(true)}>{busy ? 'Saving…' : 'Send to client'}</button>
        <button className="btn" disabled={busy || !chosen.length} onClick={() => send(false)}>Remove from client</button>
      </div>
      {err ? <div className="notice error" role="alert">{err}</div> : null}
      {result ? (
        <div className={`notice ${result.skipped.length || (result.share && result.clients.some((c) => !c.hasLink)) ? 'warn' : 'good'} small`} role="status">
          <div>{result.count} creator{result.count === 1 ? '' : 's'} {result.share ? 'on the client\'s page.' : 'taken off the client\'s page.'}</div>
          {result.skipped.map((s) => <div key={s.handle}>@{s.handle} was not sent: {s.reason}.</div>)}
          {result.share ? result.clients.map((c) => <div key={c.id}>{c.hasLink ? <>Get the link from <Link href={`/clients/${c.id}`}><u>{c.name}</u></Link>, under Client view.</> : <>{c.name} has no live link yet. <Link href={`/clients/${c.id}`}><u>Make one</u></Link> under Client view.</>}</div>) : null}
        </div>
      ) : null}
      <section className="card table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th className="sticky-col"><span className="row" style={{ gap: 10 }}><input type="checkbox" aria-label="Select all" checked={all} onChange={() => setPicked(all ? [] : rows.map((r) => r.id))} />Creator</span></th>
              <th>TikTok profile</th><th>Sent</th><th>Our decision</th><th>Client</th><th>Client&apos;s answer</th><th>Progress</th><th>Form</th><th className="num">Followers</th>
              {showPersonal ? <><th>Name</th><th>WhatsApp</th><th>Address</th></> : null}
              {columns.map((c) => <th key={c.key} title={c.label}>{c.label.length > 40 ? `${c.label.slice(0, 40)}…` : c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((r) => {
              const a = r.affiliate;
              const wa = whatsappLink(r.contact?.whatsapp);
              return (
                <tr key={r.id} className={a?.blacklisted ? 'row-bad' : undefined}>
                  <td className="sticky-col">
                    <span className="row" style={{ gap: 10 }}>
                      <input type="checkbox" aria-label={`Select @${r.handle}`} checked={chosen.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} />
                      {a ? (
                        <Link href={`/affiliates/${a.id}`} className="name-cell">
                          <Avatar src={a.avatar} name={a.name} handle={r.handle} size={28} />
                          <span><span className="ellipsis" style={{ display: 'block', maxWidth: 170 }}>@{r.handle}</span>{a.blacklisted ? <small style={{ color: 'var(--bad)' }}>Blacklisted</small> : null}</span>
                        </Link>
                      ) : `@${r.handle}`}
                    </span>
                  </td>
                  <td><a href={profileUrl(r.handle)} target="_blank" rel="noopener noreferrer">{profileUrl(r.handle)}</a></td>
                  <td>{r.sent}</td>
                  <td>{r.approval ? <Approval responseId={r.id} value={r.approval} /> : DASH}</td>
                  <td>{r.client ? <Link href={`/clients/${r.client.id}`}>{r.client.name}</Link> : DASH}{r.campaign ? <Link href={`/campaigns/${r.campaign.id}`} className="xs muted" style={{ display: 'block' }}>{r.campaign.name}</Link> : null}</td>
                  <td>{r.engagement ? <ClientAnswer e={r.engagement} /> : DASH}</td>
                  <td>{r.engagement ? <EngagementRowActions key={r.engagement.status} id={r.engagement.id} status={r.engagement.status} /> : DASH}</td>
                  <td><Link href={`/forms/${r.form.id}`}>{r.form.title}</Link></td>
                  <td className="num">{compact(a?.followers)}</td>
                  {showPersonal ? <><td>{r.contact?.realName || DASH}</td><td>{wa ? <a href={wa} target="_blank" rel="noopener noreferrer">{r.contact!.whatsapp}</a> : r.contact?.whatsapp || DASH}</td><td className="wrapcell">{r.contact?.address || DASH}</td></> : null}
                  {columns.map((c) => <td key={c.key} className="wrapcell" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.answers[c.key] || DASH}</td>)}
                </tr>
              );
            }) : <tr><td colSpan={9 + (showPersonal ? 3 : 0) + columns.length} className="muted">No responses match.</td></tr>}
          </tbody>
        </table>
      </section>
    </>
  );
}
