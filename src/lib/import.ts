// Workbook import: parse -> plan (preview with warnings) -> apply (idempotent).
import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import type { Approval, EngagementStatus, Prisma } from '@prisma/client';
import { prisma } from './db';
import { normalizeHandle, normalizedUrlKey, parseVideoLink, splitLinks } from './tiktok';
import { findByHandle } from './affiliates';

export type { Personal, PlanRow, Plan, Decisions } from './import-shared';
export { rowAction } from './import-shared';
import type { Personal, PlanRow, Plan, Decisions } from './import-shared';
import { rowAction } from './import-shared';

// ---------- cell helpers ----------
function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join('');
    if ('text' in o && o.text != null) {
      const text = typeof o.text === 'object' ? cellText(o.text as ExcelJS.CellValue) : String(o.text);
      // A video link shown as other words ("video", "here"): keep the link itself.
      const href = typeof o.hyperlink === 'string' ? o.hyperlink : '';
      if (href && !/https?:\/\//i.test(text) && /tiktok\.com\/(@[^/]+\/video\/|t\/)|\b(vt|vm)\.tiktok\.com\//i.test(href)) return href;
      return text;
    }
    if ('hyperlink' in o) return String(o.hyperlink);
    if ('result' in o) return cellText(o.result as ExcelJS.CellValue);
    if ('error' in o) return '';
  }
  return String(v);
}

const COLS: [string, RegExp][] = [
  ['handle', /tik\s*tok\s*handle/i],
  ['link', /^(link|account link)$/i],
  ['approval', /affiliate status/i],
  ['reason', /^reason$/i],
  ['status', /^status$/i],
  ['posted', /posted content/i],
  ['video', /video link/i],
  ['comment', /^comment/i],
  ['product', /^product(s|\(s\))?( to be sent)?$/i],
  ['campaign', /campaign name/i],
  ['timestamp', /^timestamp$/i],
  ['name', /^name$/i],
  ['whatsapp', /whatsapp/i],
  ['address', /address/i],
  ['activities', /interested to do the following/i],
  ['livestream', /livestream/i],
  ['videoInterest', /creating videos/i],
  ['productInterest', /(interested in the following product|which .* would you be interested|interested in promoting)/i],
];

export function mapHeader(cells: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  cells.forEach((raw, i) => {
    const h = raw.trim();
    if (!h) return;
    for (const [key, re] of COLS) {
      if (re.test(h) && out[key] === undefined) {
        out[key] = i;
        break;
      }
    }
  });
  return out;
}

const STATUS: Record<string, EngagementStatus> = {
  contacted: 'CONTACTED',
  'arrange for delivery': 'ARRANGE_DELIVERY',
  'pending content': 'PENDING_CONTENT',
  delivered: 'PENDING_CONTENT', // sample delivered, waiting on the video
  'content posted': 'CONTENT_POSTED',
  shortlisted: 'SHORTLISTED',
  declined: 'DECLINED',
  dropped: 'DROPPED',
};

function approvalOf(s: string): Approval | null {
  const v = s.trim().toLowerCase();
  if (v === 'approved') return 'APPROVED';
  if (v === 'not approved') return 'NOT_APPROVED';
  if (v === 'pending') return 'PENDING';
  return null;
}

function livestreamOf(activities: string, livestream: string): boolean | null {
  const a = activities.toLowerCase();
  if (a && /livestream/.test(a)) return true;
  const l = livestream.trim().toLowerCase();
  if (!l) return null;
  if (/not interested/.test(l)) return false;
  if (/interested|prefer to livestream/.test(l)) return true;
  return null;
}

function videoOf(activities: string, answer: string): boolean | null {
  if (/short videos/i.test(activities)) return true;
  const v = answer.trim().toLowerCase();
  if (/^(yes|yes\b.*)$/.test(v)) return true;
  if (/^(no|nope|not interested)$/.test(v)) return false;
  return null;
}

/** Campaign that holds videos posted from sign-up rows, which have no campaign of their own. */
export const SIGNUP_CAMPAIGN = 'General';

function campaignTokens(name: string, client: string): string {
  const drop = new Set(['affiliate', 'affiliates', 'campaign', 'tiktok', 'program', ...client.toLowerCase().split(/\s+/)]);
  const months: Record<string, string> = { sept: 'sep', september: 'sep', aug: 'aug', august: 'aug', jul: 'jul', july: 'jul', jun: 'jun', june: 'jun', nov: 'nov', november: 'nov', oct: 'oct', october: 'oct', dec: 'dec', december: 'dec' };
  return name
    .toLowerCase()
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !drop.has(t))
    .map((t) => months[t] ?? t)
    .sort()
    .join(' ');
}

// ---------- parse ----------
export async function buildPlan(buffer: Buffer | ArrayBuffer, opts: { clientName: string; includePersonal: boolean }): Promise<{ plan: Plan; fileHash: string }> {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const fileHash = createHash('sha256').update(buf).digest('hex');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const plan: Plan = { sheets: [], rows: [], campaigns: [], similarCampaigns: [], stats: {} };

  for (const ws of wb.worksheets) {
    const sheet = ws.name.trim();
    let headerRow = 0;
    let cols: Record<string, number> = {};
    const rowsText: { n: number; cells: string[] }[] = [];
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      const cells: string[] = [];
      for (let i = 1; i <= Math.max(ws.columnCount, r.cellCount); i++) cells.push(cellText(r.getCell(i).value));
      rowsText.push({ n, cells });
    });
    for (const r of rowsText.slice(0, 6)) {
      const m = mapHeader(r.cells);
      if (m.handle !== undefined) {
        headerRow = r.n;
        cols = m;
        break;
      }
    }
    if (!headerRow) continue;
    // Campaign tabs: a campaign or video link column, or a progress tracker (Status + Posted content) that isn't a sign-up form.
    const tracker = cols.status !== undefined && cols.posted !== undefined && cols.timestamp === undefined;
    const kind: 'campaign' | 'recruitment' = cols.campaign !== undefined || cols.video !== undefined || tracker ? 'campaign' : 'recruitment';
    const get = (cells: string[], k: string) => (cols[k] === undefined ? '' : (cells[cols[k]] ?? '').trim());
    const dataRows = rowsText.filter((r) => r.n > headerRow && get(r.cells, 'handle'));
    const sheetHasCampaignNames = dataRows.some((r) => get(r.cells, 'campaign'));
    plan.sheets.push({
      name: sheet,
      kind,
      rows: dataRows.length,
      headerRow,
      columns: Object.fromEntries(Object.entries(cols).filter(([k]) => opts.includePersonal || !['name', 'whatsapp', 'address'].includes(k)).map(([k, i]) => [k, String.fromCharCode(65 + i)])),
    });

    for (const r of dataRows) {
      const c = r.cells;
      const handleRaw = get(c, 'handle');
      const warnings: string[] = [];
      const notes: string[] = [];
      let handle = normalizeHandle(handleRaw);
      const linkRaw = get(c, 'link');
      const linkMatch = linkRaw.match(/tiktok\.com\/@([^/?\s]+)/i);
      const linkHandle = linkMatch ? normalizeHandle(decodeURIComponent(linkMatch[1])) : null;
      if (handleRaw !== handleRaw.trim() || /^@/.test(handleRaw) || handleRaw.trim() !== handleRaw.trim().toLowerCase()) notes.push('Handle cleaned (spaces, @ or capitals).');
      let needs: PlanRow['needs'] = null;
      let defaultSkip = false;
      if (!handle && linkHandle) {
        handle = linkHandle;
        notes.push('Handle taken from the profile link.');
      }
      if (!handle) {
        warnings.push(`"${handleRaw}" is not a valid TikTok handle.`);
        needs = 'handle';
        defaultSkip = true;
      } else if (linkHandle && linkHandle !== handle) {
        warnings.push(`Handle says @${handle} but the link says @${linkHandle}.`);
        needs = 'handle';
      }
      if (handle && /^(test|testing|na|n\/a)$/i.test(handle)) {
        warnings.push('Looks like a test entry.');
        defaultSkip = true;
      }

      const videoCell = get(c, 'video') || get(c, 'posted');
      const videoLinks = splitLinks(videoCell).map((l) => (/^@\/video\//.test(l) && handle ? `https://www.tiktok.com/@${handle}${l.slice(1)}` : l));
      if (videoLinks.some((l, i) => l !== splitLinks(videoCell)[i])) notes.push('Link had no handle: filled in from the handle column.');
      if (videoLinks.length > 1) notes.push(`${videoLinks.length} links in one cell: split into separate videos.`);
      for (const l of videoLinks) {
        const p = parseVideoLink(l);
        if (p.kind === 'invalid') warnings.push(`Link "${l.slice(0, 60)}" is not usable: ${p.error} Kept as a note.`);
        else if (p.kind === 'short') notes.push('Short link: opened after import.');
        else if (!p.handle) notes.push('Video link has no handle; matched by video ID.');
      }
      if (videoCell && !videoLinks.length) warnings.push('Video cell has text but no link. Kept as a note.');
      if (kind === 'recruitment' && videoLinks.length) notes.push(`No campaign on this tab: videos go under the "${SIGNUP_CAMPAIGN}" campaign.`);

      let campaign: string | null = null;
      if (kind === 'campaign') {
        campaign = get(c, 'campaign') || (sheetHasCampaignNames ? null : sheet);
        if (!campaign) {
          warnings.push('No campaign name on this row.');
          needs = 'campaign';
        } else if (!get(c, 'campaign')) notes.push(`No campaign column filled on this tab: using "${sheet}".`);
      }
      const statusRaw = get(c, 'status') || null;
      let status: EngagementStatus | null = null;
      if (kind === 'campaign') {
        status = statusRaw ? STATUS[statusRaw.toLowerCase()] ?? null : null;
        if (statusRaw && !status) warnings.push(`Unknown progress "${statusRaw}": saved as Shortlisted.`);
        if (!status) status = 'SHORTLISTED';
      }
      const approvalRaw = get(c, 'approval');
      const approval = approvalRaw ? approvalOf(approvalRaw) : null;
      if (approvalRaw && !approval) warnings.push(`Unknown approval "${approvalRaw}".`);
      if (approval === 'NOT_APPROVED') notes.push('Not approved: saved as a recruitment decision, not a blacklist.');
      const activities = get(c, 'activities');
      const livestreamAnswer = activities || get(c, 'livestream') || null;
      const videoAnswer = activities || get(c, 'videoInterest') || null;
      const canLivestream = livestreamOf(activities, get(c, 'livestream'));
      const canVideo = videoOf(activities, get(c, 'videoInterest'));
      const ts = get(c, 'timestamp');
      const submittedAt = ts && !Number.isNaN(new Date(ts).getTime()) ? new Date(ts).toISOString() : null;
      const products =
        kind === 'campaign'
          ? get(c, 'product')
              .split(/\s*,\s*/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      const row: PlanRow = {
        key: `${sheet}:${r.n}`,
        sheet,
        row: r.n,
        kind,
        handleRaw,
        handle,
        linkHandle,
        match: { type: 'new' },
        campaign,
        status,
        statusRaw,
        products,
        videoLinks,
        comment: get(c, 'comment') || null,
        approval,
        reason: get(c, 'reason') || null,
        contactStatus: kind === 'recruitment' ? statusRaw : null,
        productInterest: get(c, 'productInterest') || null,
        livestreamAnswer,
        videoAnswer,
        canLivestream,
        canVideo,
        submittedAt,
        warnings,
        notes,
        needs,
        defaultSkip,
      };
      if (opts.includePersonal) {
        const personal: Personal = {};
        if (get(c, 'name')) personal.realName = get(c, 'name');
        if (get(c, 'whatsapp')) personal.whatsapp = get(c, 'whatsapp').replace(/\.0$/, '');
        if (get(c, 'address')) personal.address = get(c, 'address');
        if (Object.keys(personal).length) row.personal = personal;
      }
      plan.rows.push(row);
    }
  }

  // Match against existing affiliates
  const handles = [...new Set(plan.rows.map((r) => r.handle).filter((h): h is string => !!h))];
  const known = new Map<string, { id: string; handle: string }>();
  for (const h of handles) {
    const a = await findByHandle(h);
    if (a) known.set(h, { id: a.id, handle: a.handle });
  }
  const loose = (h: string) => h.replace(/[._]/g, '');
  const all = await prisma.affiliate.findMany({ select: { id: true, handle: true } });
  const looseIndex = new Map<string, { id: string; handle: string }>();
  for (const a of all) looseIndex.set(loose(a.handle), a);
  for (const r of plan.rows) {
    if (!r.handle) continue;
    const k = known.get(r.handle);
    if (k) {
      r.match = { type: 'existing', affiliateId: k.id, existingHandle: k.handle };
      if (k.handle !== r.handle) r.notes.push(`Matched to @${k.handle} (handle changed).`);
      continue;
    }
    const near = looseIndex.get(loose(r.handle));
    if (near && near.handle !== r.handle) {
      r.match = { type: 'ambiguous', affiliateId: near.id, existingHandle: near.handle, note: `Similar to existing @${near.handle}.` };
      r.warnings.push(`Similar to existing @${near.handle}. Same person?`);
      r.needs = r.needs ?? 'match';
    }
  }

  // Duplicate rows inside the same campaign
  const seenEng = new Map<string, string>();
  for (const r of plan.rows) {
    if (r.kind !== 'campaign' || !r.handle || !r.campaign) continue;
    const k = `${r.campaign.toLowerCase()}|${r.handle}`;
    const prev = seenEng.get(k);
    if (prev) r.notes.push(`Same creator and campaign as ${prev}: merged, not counted twice.`);
    else seenEng.set(k, r.key);
  }

  // Campaign names that look alike
  plan.campaigns = [...new Set(plan.rows.map((r) => r.campaign).filter((c): c is string => !!c))].sort();
  for (let i = 0; i < plan.campaigns.length; i++) {
    for (let j = i + 1; j < plan.campaigns.length; j++) {
      const a = campaignTokens(plan.campaigns[i], opts.clientName);
      if (a && a === campaignTokens(plan.campaigns[j], opts.clientName)) plan.similarCampaigns.push([plan.campaigns[i], plan.campaigns[j]]);
    }
  }

  const uniq = new Set(plan.rows.map((r) => r.handle).filter(Boolean));
  plan.stats = {
    rows: plan.rows.length,
    handles: uniq.size,
    existing: new Set(plan.rows.filter((r) => r.match.type === 'existing').map((r) => r.handle)).size,
    videoLinks: plan.rows.reduce((a, r) => a + r.videoLinks.length, 0),
    multiLinkCells: plan.rows.filter((r) => r.videoLinks.length > 1).length,
    needsReview: plan.rows.filter((r) => r.needs).length,
    approved: plan.rows.filter((r) => r.approval === 'APPROVED').length,
    notApproved: plan.rows.filter((r) => r.approval === 'NOT_APPROVED').length,
    pending: plan.rows.filter((r) => r.approval === 'PENDING').length,
  };
  return { plan, fileHash };
}

// ---------- apply ----------
export type ApplySummary = {
  affiliatesCreated: number;
  affiliatesMatched: number;
  campaignsCreated: number;
  engagementsCreated: number;
  engagementsUpdated: number;
  videosCreated: number;
  videosAlreadyTracked: number;
  recruitmentsCreated: number;
  recruitmentsUpdated: number;
  recruitmentsReplaced: number;
  contactsSaved: number;
  keptManualEdits: number;
  rowsSkipped: number;
  rowsWaiting: number;
  newVideoIds: string[];
};

export async function applyPlan(batchId: string, userId: string): Promise<ApplySummary> {
  const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (batch.status !== 'PREVIEW') throw new Error('This import was already applied or discarded.');
  const plan = batch.plan as unknown as Plan;
  const decisions = (batch.decisions ?? {}) as Decisions;
  const s: ApplySummary = {
    affiliatesCreated: 0,
    affiliatesMatched: 0,
    campaignsCreated: 0,
    engagementsCreated: 0,
    engagementsUpdated: 0,
    videosCreated: 0,
    videosAlreadyTracked: 0,
    recruitmentsCreated: 0,
    recruitmentsUpdated: 0,
    recruitmentsReplaced: 0,
    contactsSaved: 0,
    keptManualEdits: 0,
    rowsSkipped: 0,
    rowsWaiting: 0,
    newVideoIds: [],
  };

  await prisma.$transaction(
    async (tx) => {
      const client = await tx.client.upsert({ where: { name: batch.clientName }, update: {}, create: { name: batch.clientName } });
      const affCache = new Map<string, string>();
      const matchedSeen = new Set<string>();
      const createdSeen = new Set<string>();
      const link = (r: PlanRow, entityType: string, entityId: string) =>
        tx.importRowLink.upsert({
          where: { batchId_sheet_row_entityType_entityId: { batchId, sheet: r.sheet, row: r.row, entityType, entityId } },
          update: {},
          create: { batchId, sheet: r.sheet, row: r.row, entityType, entityId },
        });

      async function affiliateFor(r: PlanRow, handle: string, matchId: string | null): Promise<string> {
        if (matchId) {
          if (!matchedSeen.has(matchId)) {
            matchedSeen.add(matchId);
            s.affiliatesMatched++;
          }
          return matchId;
        }
        const cached = affCache.get(handle);
        if (cached) return cached;
        const hist = await tx.affiliateHandle.findUnique({ where: { handle } });
        let a = hist ? await tx.affiliate.findUnique({ where: { id: hist.affiliateId } }) : await tx.affiliate.findUnique({ where: { handle } });
        if (!a) {
          a = await tx.affiliate.create({ data: { handle, source: 'import', createdById: userId, enrichmentStatus: 'NEEDS_REFRESH', nextRefreshAt: new Date() } });
          await tx.affiliateHandle.create({ data: { affiliateId: a.id, handle } });
          createdSeen.add(a.id);
          s.affiliatesCreated++;
        } else if (!createdSeen.has(a.id) && !matchedSeen.has(a.id)) {
          matchedSeen.add(a.id);
          s.affiliatesMatched++;
        }
        affCache.set(handle, a.id);
        return a.id;
      }

      async function setCapabilities(affiliateId: string, r: PlanRow) {
        if (r.canLivestream == null && r.canVideo == null) return;
        const a = await tx.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
        const data: Prisma.AffiliateUpdateInput = {};
        // Only fill unknowns from explicit form answers; never overwrite a person's edit
        if (r.canLivestream != null && a.canLivestream == null && !a.manualFields.includes('canLivestream')) data.canLivestream = r.canLivestream;
        if (r.canVideo != null && a.canVideo == null && !a.manualFields.includes('canVideo')) data.canVideo = r.canVideo;
        if (Object.keys(data).length) await tx.affiliate.update({ where: { id: affiliateId }, data });
      }

      async function addVideos(r: PlanRow, affiliateId: string, campaignId: string | null, engagementId: string | null) {
        for (const raw of r.videoLinks) {
          const p = parseVideoLink(raw);
          if (p.kind === 'invalid') continue;
          const key = p.kind === 'video' ? `v:${p.videoId}` : `u:${normalizedUrlKey(p.url)}`;
          const existing = (await tx.trackedVideo.findUnique({ where: { dedupeKey: key } })) ?? (await tx.trackedVideo.findFirst({ where: { sourceUrls: { has: raw } } }));
          if (existing) {
            s.videosAlreadyTracked++;
            const patch: Prisma.TrackedVideoUpdateInput = {};
            if (!existing.campaignId && campaignId) patch.campaign = { connect: { id: campaignId } };
            if (!existing.engagementId && engagementId) patch.engagement = { connect: { id: engagementId } };
            if (!existing.sourceUrls.includes(raw)) patch.sourceUrls = { push: raw };
            if (Object.keys(patch).length) await tx.trackedVideo.update({ where: { id: existing.id }, data: patch });
            await link(r, 'video', existing.id);
            continue;
          }
          const v = await tx.trackedVideo.create({
            data: {
              dedupeKey: key,
              videoId: p.kind === 'video' ? p.videoId : null,
              url: raw,
              sourceUrls: [raw],
              canonicalUrl: p.kind === 'video' ? p.canonicalUrl : null,
              authorHandle: p.kind === 'video' ? p.handle : null,
              affiliateId,
              campaignId,
              engagementId,
              addedById: userId,
            },
          });
          s.videosCreated++;
          s.newVideoIds.push(v.id);
          await link(r, 'video', v.id);
        }
      }

      for (const r of plan.rows) {
        const act = rowAction(r, decisions);
        if (!act.apply) {
          if (act.waiting) s.rowsWaiting++;
          else s.rowsSkipped++;
          continue;
        }
        const affiliateId = await affiliateFor(r, act.handle!, act.matchId);
        await link(r, 'affiliate', affiliateId);
        await setCapabilities(affiliateId, r);

        if (r.kind === 'campaign') {
          let campaign = await tx.campaign.findUnique({ where: { clientId_name: { clientId: client.id, name: act.campaign! } } });
          if (!campaign) {
            campaign = await tx.campaign.create({ data: { clientId: client.id, name: act.campaign! } });
            s.campaignsCreated++;
          }
          const productIds: string[] = [];
          for (const name of r.products) {
            const p = await tx.product.upsert({ where: { clientId_name: { clientId: client.id, name } }, update: {}, create: { clientId: client.id, name } });
            await tx.campaignProduct.upsert({ where: { campaignId_productId: { campaignId: campaign.id, productId: p.id } }, update: {}, create: { campaignId: campaign.id, productId: p.id } });
            productIds.push(p.id);
          }
          const existing = await tx.engagement.findUnique({ where: { campaignId_affiliateId: { campaignId: campaign.id, affiliateId } } });
          let engagementId: string;
          if (!existing) {
            const e = await tx.engagement.create({
              data: { campaignId: campaign.id, affiliateId, status: r.status ?? 'SHORTLISTED', notes: r.comment, createdById: userId },
            });
            engagementId = e.id;
            s.engagementsCreated++;
          } else {
            engagementId = existing.id;
            const data: Prisma.EngagementUpdateInput = {};
            const order: EngagementStatus[] = ['SHORTLISTED', 'CONTACTED', 'ARRANGE_DELIVERY', 'PENDING_CONTENT', 'CONTENT_POSTED'];
            if (r.status && r.status !== existing.status) {
              if (existing.manualFields.includes('status')) s.keptManualEdits++;
              else if (order.indexOf(r.status) > order.indexOf(existing.status)) data.status = r.status; // never move backwards
            }
            if (r.comment && !existing.notes) data.notes = r.comment;
            else if (r.comment && existing.notes && !existing.notes.includes(r.comment) && !existing.manualFields.includes('notes')) data.notes = `${existing.notes}\n${r.comment}`;
            if (Object.keys(data).length) {
              await tx.engagement.update({ where: { id: existing.id }, data });
              s.engagementsUpdated++;
            }
          }
          for (const pid of productIds) {
            await tx.engagementProduct.upsert({ where: { engagementId_productId: { engagementId, productId: pid } }, update: {}, create: { engagementId, productId: pid } });
          }
          await link(r, 'engagement', engagementId);
          await addVideos(r, affiliateId, campaign.id, engagementId);
          // Earlier imports read tracker tabs as sign-up forms: drop those sign-up records for this tab and creator.
          s.recruitmentsReplaced += (await tx.recruitmentRecord.deleteMany({ where: { sourceKey: { startsWith: `${client.id}|${r.sheet}|${act.handle}|` } } })).count;
        } else {
          const sourceKey = `${client.id}|${r.sheet}|${act.handle}|${r.submittedAt ?? `row${r.row}`}`;
          const fields = {
            approval: r.approval,
            reason: r.reason,
            contactStatus: r.contactStatus,
            productInterest: r.productInterest,
            livestreamAnswer: r.livestreamAnswer,
            videoAnswer: r.videoAnswer,
          };
          const existing = await tx.recruitmentRecord.findUnique({ where: { sourceKey } });
          if (!existing) {
            const rec = await tx.recruitmentRecord.create({
              data: { sourceKey, affiliateId, clientId: client.id, drive: r.sheet, submittedAt: r.submittedAt ? new Date(r.submittedAt) : null, ...fields },
            });
            s.recruitmentsCreated++;
            await link(r, 'recruitment', rec.id);
          } else {
            const data: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(fields)) {
              if (existing.manualFields.includes(k)) {
                if ((existing as Record<string, unknown>)[k] !== v) s.keptManualEdits++;
                continue;
              }
              if ((existing as Record<string, unknown>)[k] !== v) data[k] = v;
            }
            if (Object.keys(data).length) {
              await tx.recruitmentRecord.update({ where: { id: existing.id }, data });
              s.recruitmentsUpdated++;
            }
            await link(r, 'recruitment', existing.id);
          }
          if (r.personal && batch.includePersonal) {
            await tx.restrictedContact.upsert({
              where: { sourceKey },
              update: { ...r.personal },
              create: { sourceKey, affiliateId, ...r.personal },
            });
            s.contactsSaved++;
          }
          if (r.videoLinks.length) {
            // Sign-up rows have no campaign, but their posted videos still belong to this client.
            let campaign = await tx.campaign.findUnique({ where: { clientId_name: { clientId: client.id, name: SIGNUP_CAMPAIGN } } });
            if (!campaign) {
              campaign = await tx.campaign.create({ data: { clientId: client.id, name: SIGNUP_CAMPAIGN } });
              s.campaignsCreated++;
            }
            let engagement = await tx.engagement.findUnique({ where: { campaignId_affiliateId: { campaignId: campaign.id, affiliateId } } });
            if (!engagement) {
              engagement = await tx.engagement.create({ data: { campaignId: campaign.id, affiliateId, status: 'CONTENT_POSTED', createdById: userId } });
              s.engagementsCreated++;
            } else if (engagement.status !== 'CONTENT_POSTED' && !engagement.manualFields.includes('status')) {
              await tx.engagement.update({ where: { id: engagement.id }, data: { status: 'CONTENT_POSTED' } });
              s.engagementsUpdated++;
            }
            await link(r, 'engagement', engagement.id);
            await addVideos(r, affiliateId, campaign.id, engagement.id);
          }
        }
      }

      // Personal details are not kept in the stored preview once applied.
      const cleaned: Plan = { ...plan, rows: plan.rows.map(({ personal: _p, ...rest }) => rest) };
      await tx.importBatch.update({
        where: { id: batchId },
        data: { status: 'APPLIED', appliedAt: new Date(), plan: cleaned as unknown as Prisma.InputJsonValue, summary: { ...s, newVideoIds: undefined } as unknown as Prisma.InputJsonValue },
      });
      await tx.auditLog.create({ data: { userId, action: 'import.apply', entity: 'import', entityId: batchId, detail: { ...s, newVideoIds: s.newVideoIds.length } } });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return s;
}
