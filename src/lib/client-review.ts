// Sending creators to a client for approval, and how their progress reads to the client.
// Safe for the browser: no database or Node modules here.
import { STATUS_LABEL, statusTone } from './format';

export type Decision = 'APPROVED' | 'NOT_APPROVED' | 'PENDING';
export type PortalTalent = {
  id: string;
  handle: string;
  profileUrl: string;
  avatar: string | null;
  followers: number | null;
  engagementRate: number | null;
  canLivestream: boolean | null;
  canVideo: boolean | null;
  campaign: string;
  status: string;
  decision: Decision | null;
  note: string | null;
  videos: number;
};

/** Before anything has moved, or while the only step taken is the one an approval triggers. */
export const canDecide = (status: string, decision: string | null) => status === 'SHORTLISTED' || status === 'CONTACTED' || (status === 'ARRANGE_DELIVERY' && !!decision);
export const isWaiting = (t: { status: string; decision: string | null }) => !t.decision && canDecide(t.status, t.decision);

/** One word for where a creator is, as the client sees it. */
export function clientStage(t: { status: string; decision: string | null }): { key: string; label: string; tone: string } {
  if (t.status === 'PENDING_CONTENT' || t.status === 'CONTENT_POSTED') return { key: t.status, label: STATUS_LABEL[t.status], tone: statusTone(t.status) };
  if (t.status === 'DECLINED' || t.status === 'DROPPED') return { key: 'OUT', label: 'Not going ahead', tone: 'neutral' };
  if (t.decision === 'NOT_APPROVED') return { key: 'NO', label: 'Not approved', tone: 'bad' };
  if (t.status === 'ARRANGE_DELIVERY') return { key: t.status, label: STATUS_LABEL[t.status], tone: 'info' };
  if (t.decision === 'APPROVED') return { key: 'YES', label: 'Approved', tone: 'good' };
  return { key: 'WAITING', label: 'Waiting for approval', tone: 'warn' };
}

/** For the team: has it been sent, and what did the client say. */
export function clientAnswer(e: { clientSharedAt: Date | string | null; clientDecision: string | null }): { label: string; tone: string } {
  if (e.clientDecision === 'APPROVED') return { label: 'Client approved', tone: 'good' };
  if (e.clientDecision === 'NOT_APPROVED') return { label: 'Client declined', tone: 'bad' };
  return e.clientSharedAt ? { label: 'Sent to client', tone: 'info' } : { label: 'Not sent', tone: 'neutral' };
}
