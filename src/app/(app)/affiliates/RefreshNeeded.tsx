'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { api } from '@/components/client-fetch';

/** "Refresh N that need it": puts every profile still missing data at the front of the lookup queue. */
export function RefreshNeeded({ count, lookupsOn }: { count: number; lookupsOn: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  if (!count && !msg) return null;
  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ queued: number; perHour: number }>('/api/affiliates/refresh-needed', { method: 'POST' });
      const hours = r.perHour ? Math.ceil(r.queued / r.perHour) : 0;
      setMsg({ good: true, text: r.queued ? `Queued ${r.queued}. About ${r.perHour} an hour${hours > 1 ? `, so roughly ${hours} hours` : ''}.` : 'Nothing needs a refresh.' });
      router.refresh();
    } catch (e) {
      setMsg({ good: false, text: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <>
      {msg ? <span className={`pill t-${msg.good ? 'good' : 'bad'}`} role="status" style={{ maxWidth: 320, whiteSpace: 'normal' }}>{msg.text}</span> : null}
      {count ? (
        <button
          className="btn"
          onClick={run}
          disabled={busy || !lookupsOn}
          title={lookupsOn ? 'Look up every profile that is missing data or needs a refresh' : 'Add APIFY_TOKEN in Railway to turn on TikTok lookups'}
        >
          <Icon name="refresh" size={14} />
          {busy ? 'Queuing…' : `Refresh ${count.toLocaleString()} that need it`}
        </button>
      ) : null}
    </>
  );
}
