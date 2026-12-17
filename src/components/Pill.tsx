import { APPROVAL_LABEL, STATUS_LABEL, statusTone } from '@/lib/format';

export function StatusPill({ status }: { status: string }) {
  return <span className={`pill t-${statusTone(status)}`}>{STATUS_LABEL[status] ?? status}</span>;
}
export function ApprovalPill({ approval }: { approval: string | null | undefined }) {
  if (!approval) return null;
  const tone = approval === 'APPROVED' ? 'good' : approval === 'NOT_APPROVED' ? 'bad' : 'warn';
  return <span className={`pill t-${tone}`}>{APPROVAL_LABEL[approval]}</span>;
}
export function DataPill({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    OK: ['good', 'Data fresh'],
    PENDING: ['neutral', 'Not looked up'],
    NEEDS_REFRESH: ['warn', 'Needs refresh'],
    FAILED: ['bad', 'Lookup failed'],
    NOT_FOUND: ['bad', 'Account not found'],
  };
  const [tone, label] = map[status] ?? ['neutral', status];
  return <span className={`pill t-${tone}`}>{label}</span>;
}
