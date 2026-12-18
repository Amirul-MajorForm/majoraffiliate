'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/client-fetch';
import { Icon } from '@/components/Icon';

/** Refreshes views, likes and covers for a client's or a campaign's videos. Updates land within a few minutes. */
export function RefreshStats({ clientId, campaignId, statsAt }: { clientId?: string; campaignId?: string; statsAt: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function go() {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ queued: number }>('/api/videos/refresh-stats', { body: { clientId, campaignId } });
      setMsg({ ok: true, text: `Refreshing ${r.queued} video${r.queued === 1 ? '' : 's'}. New numbers show up within a few minutes.` });
      // Pick up results as they land.
      for (const s of [45, 120, 240]) setTimeout(() => router.refresh(), s * 1000);
    } catch (ex) {
      setMsg({ ok: false, text: (ex as Error).message });
    }
    setBusy(false);
  }

  return (
    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
      <span className="xs muted">{statsAt ? `Stats from ${statsAt}` : 'No stats yet'}</span>
      <button type="button" className="btn" onClick={go} disabled={busy || !!msg?.ok} title="Update views, likes and covers from TikTok">
        <Icon name="refresh" size={14} />{busy ? 'Starting…' : 'Refresh stats'}
      </button>
      {msg ? <span role="status" className="xs" style={{ color: msg.ok ? 'var(--good)' : 'var(--bad)', maxWidth: 260 }}>{msg.text}</span> : null}
    </div>
  );
}
