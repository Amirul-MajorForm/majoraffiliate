import type { Approval, EngagementStatus } from '@prisma/client';
import { normalizeHandle } from './tiktok';

// Types and row logic shared by the server import and the preview screen (no server-only imports here).

export type Personal = { realName?: string; whatsapp?: string; address?: string };

export type PlanRow = {
  key: string; // "<sheet>:<row>"
  sheet: string;
  row: number;
  kind: 'recruitment' | 'campaign';
  handleRaw: string;
  handle: string | null;
  linkHandle: string | null;
  match: { type: 'new' | 'existing' | 'ambiguous'; affiliateId?: string; existingHandle?: string; note?: string };
  campaign: string | null;
  status: EngagementStatus | null;
  statusRaw: string | null;
  products: string[];
  videoLinks: string[];
  comment: string | null;
  approval: Approval | null;
  reason: string | null;
  contactStatus: string | null;
  productInterest: string | null;
  livestreamAnswer: string | null;
  videoAnswer: string | null;
  canLivestream: boolean | null;
  canVideo: boolean | null;
  submittedAt: string | null;
  personal?: Personal;
  warnings: string[];
  notes: string[];
  needs: null | 'campaign' | 'match' | 'handle';
  defaultSkip: boolean;
};

export type Plan = {
  sheets: { name: string; kind: 'recruitment' | 'campaign'; rows: number; headerRow: number; columns: Record<string, string> }[];
  rows: PlanRow[];
  campaigns: string[];
  similarCampaigns: [string, string][];
  stats: Record<string, number>;
};

export type Decisions = {
  rows?: Record<string, { skip?: boolean; campaign?: string; match?: 'new' | string; handle?: string }>;
  mergeCampaigns?: Record<string, string>; // from -> to
};

export function rowAction(r: PlanRow, d: Decisions): { apply: boolean; waiting: boolean; handle: string | null; campaign: string | null; matchId: string | null } {
  const rd = d.rows?.[r.key] ?? {};
  const merge = d.mergeCampaigns ?? {};
  const skip = rd.skip ?? r.defaultSkip;
  const handle = rd.handle ? normalizeHandle(rd.handle) : r.handle;
  let campaign = rd.campaign?.trim() || r.campaign;
  if (campaign && merge[campaign]) campaign = merge[campaign];
  let matchId: string | null = r.match.type === 'existing' ? r.match.affiliateId ?? null : null;
  let waiting = false;
  if (r.needs === 'match') {
    if (!rd.match) waiting = true;
    else matchId = rd.match === 'new' ? null : rd.match;
  }
  if (r.needs === 'handle' && !rd.handle && r.handle && r.linkHandle && r.linkHandle !== r.handle) waiting = true;
  if (!handle) waiting = true;
  if (r.kind === 'campaign' && !campaign) waiting = true;
  return { apply: !skip && !waiting, waiting: !skip && waiting, handle, campaign, matchId };
}

