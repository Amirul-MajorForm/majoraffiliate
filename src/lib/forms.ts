// Sign-up forms: saving a form, and sending each submission through the app.
import { createHash } from 'node:crypto';
import type { Form, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { HttpError } from './api';
import { createAffiliate } from './affiliates';
import { parseOrResolve } from './resolve';
import { checkLinks, saveLinks } from './videos';
import { SIGNUP_CAMPAIGN } from './import';
import { splitLinks, tidyHandleAnswer } from './tiktok';
import { checkAnswers, LIVE_OPTION, parseFields, PERSONAL, VIDEO_OPTION, type AnswerValue, type FieldKind, type FormField, type SavedAnswer } from './forms-shared';

export const FORM_LIMITS = { perPersonPerHour: 20, perFormPerHour: 300, maxVideos: 10 };

export const FormInput = z.object({
  title: z.string().trim().min(1, 'Give the form a title.').max(160),
  description: z.string().trim().max(4000).nullable().optional(),
  thankYou: z.string().trim().max(1000).nullable().optional(),
  clientId: z.string().nullable().optional(),
  campaign: z.string().trim().max(160).nullable().optional(),
  fields: z.unknown(),
});

/** Turns the builder's input into columns. A typed campaign is matched by name for that client, or created. */
export async function formData(raw: unknown) {
  const p = FormInput.safeParse(raw);
  if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? 'Some fields are not valid.');
  const b = p.data;
  const f = parseFields(b.fields);
  if (!f.ok) throw new HttpError(400, f.error);
  let campaignId: string | null = null;
  if (b.clientId && !(await prisma.client.findUnique({ where: { id: b.clientId } }))) throw new HttpError(404, 'Client not found.');
  if (b.campaign) {
    if (!b.clientId) throw new HttpError(400, 'Choose a client before typing a campaign.');
    campaignId = await campaignFor(b.clientId, b.campaign);
  }
  return {
    title: b.title,
    description: b.description || null,
    thankYou: b.thankYou || null,
    clientId: b.clientId || null,
    campaignId,
    fields: f.fields as unknown as Prisma.InputJsonValue,
  };
}

async function campaignFor(clientId: string, name: string): Promise<string> {
  const found = await prisma.campaign.findFirst({ where: { clientId, name: { equals: name, mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } });
  if (found) return found.id;
  return (await prisma.campaign.upsert({ where: { clientId_name: { clientId, name } }, update: {}, create: { clientId, name } })).id;
}

export const recruitmentKey = (formId: string, affiliateId: string) => `form|${formId}|${affiliateId}`;

export type SubmitResult = { ok: true; responseId: string; newVideoIds: string[] } | { ok: false; status: number; error: string; errors?: Record<string, string> };

/**
 * One public submission. Creates or finds the creator, then records the sign-up for the form's client,
 * the contact details, the campaign and any video links. Nothing here tells the sender what we already know
 * about a creator (existing, blacklisted), and existing profile data is only filled in, never overwritten.
 */
export async function submitForm(form: Form, raw: Record<string, unknown>, ip: string): Promise<SubmitResult> {
  const fields = form.fields as unknown as FormField[];
  const { answers, errors } = checkAnswers(fields, raw);
  if (Object.keys(errors).length) return { ok: false, status: 400, error: 'Check the highlighted answers.', errors };

  const ipHash = createHash('sha256').update(`${form.token}|${ip}`).digest('hex').slice(0, 32);
  const since = new Date(Date.now() - 3600e3);
  const [byPerson, byForm] = await Promise.all([
    prisma.formResponse.count({ where: { ipHash, createdAt: { gte: since } } }),
    prisma.formResponse.count({ where: { formId: form.id, createdAt: { gte: since } } }),
  ]);
  if (byPerson >= FORM_LIMITS.perPersonPerHour || byForm >= FORM_LIMITS.perFormPerHour) return { ok: false, status: 429, error: 'Too many answers were sent just now. Please try again in an hour.' };

  const of = (k: FieldKind): AnswerValue | undefined => {
    const f = fields.find((x) => x.kind === k);
    return f ? answers[f.id] : undefined;
  };
  const text = (k: FieldKind) => (typeof of(k) === 'string' ? (of(k) as string) : null);
  const many = (k: FieldKind) => (Array.isArray(of(k)) ? (of(k) as string[]) : null);

  const handleField = fields.find((f) => f.kind === 'handle')!;
  const who = await parseOrResolve(tidyHandleAnswer(text('handle') ?? ''));
  if (!who.ok) return { ok: false, status: 400, error: 'Check the highlighted answers.', errors: { [handleField.id]: who.error } };

  const caps = many('capability');
  const canLivestream = caps ? caps.includes(LIVE_OPTION) : null;
  const canVideo = caps ? caps.includes(VIDEO_OPTION) : null;
  const make = () => createAffiliate({ handle: who.handle, source: 'form', canLivestream, canVideo });
  // Two people sending the same handle at the same moment: the second finds the first one's record.
  const { affiliate, created } = await make().catch((e) => {
    if ((e as { code?: string }).code === 'P2002') return make();
    throw e;
  });
  const checks = text('videos') ? await checkLinks(splitLinks(text('videos')).slice(0, FORM_LIMITS.maxVideos).join('\n'), { affiliateHandle: affiliate.handle }) : [];

  const kept: SavedAnswer[] = fields.filter((f) => !PERSONAL.includes(f.kind) && answers[f.id] !== undefined).map((f) => ({ id: f.id, label: f.label, value: answers[f.id] }));
  const personal = Object.fromEntries(Object.entries({ realName: text('name'), whatsapp: text('whatsapp'), address: text('address') }).filter(([, v]) => v));

  return prisma.$transaction(async (tx) => {
    if (!created) {
      const patch: Prisma.AffiliateUpdateInput = {};
      if (canLivestream != null && affiliate.canLivestream == null && !affiliate.manualFields.includes('canLivestream')) patch.canLivestream = canLivestream;
      if (canVideo != null && affiliate.canVideo == null && !affiliate.manualFields.includes('canVideo')) patch.canVideo = canVideo;
      if (Object.keys(patch).length) await tx.affiliate.update({ where: { id: affiliate.id }, data: patch });
    }

    const sourceKey = recruitmentKey(form.id, affiliate.id);
    const signup = {
      clientId: form.clientId,
      drive: form.title,
      submittedAt: new Date(),
      productInterest: many('product')?.join(', ') ?? null,
      livestreamAnswer: caps?.join(', ') ?? null,
      videoAnswer: caps?.join(', ') ?? null,
    };
    // Sending the form again updates the sign-up. The team's approval decision stays as it is.
    const recruitment = await tx.recruitmentRecord.upsert({ where: { sourceKey }, update: signup, create: { sourceKey, affiliateId: affiliate.id, approval: 'PENDING', ...signup } });
    if (Object.keys(personal).length) {
      await tx.restrictedContact.upsert({ where: { sourceKey }, update: personal, create: { sourceKey, affiliateId: affiliate.id, ...personal } });
    }

    // Blacklisted creators are recorded but not put on a campaign: that needs a person and a reason.
    let campaignId: string | null = null;
    let engagementId: string | null = null;
    let newVideoIds: string[] = [];
    if (!affiliate.isBlacklisted) {
      campaignId = form.campaignId;
      const usable = checks.some((c) => c.outcome === 'add' || c.outcome === 'unresolved');
      if (!campaignId && form.clientId && usable) {
        const where = { clientId_name: { clientId: form.clientId, name: SIGNUP_CAMPAIGN } };
        campaignId = (await tx.campaign.upsert({ where, update: {}, create: where.clientId_name })).id;
      }
      if (campaignId) {
        const e = await tx.engagement.upsert({
          where: { campaignId_affiliateId: { campaignId, affiliateId: affiliate.id } },
          update: {},
          create: { campaignId, affiliateId: affiliate.id, status: 'SHORTLISTED', approval: recruitment.approval },
        });
        engagementId = e.id;
      }
      if (usable) newVideoIds = (await saveLinks(checks, { affiliateId: affiliate.id, campaignId }, tx)).map((v) => v.id);
    }

    const r = await tx.formResponse.create({
      data: { formId: form.id, affiliateId: affiliate.id, recruitmentId: recruitment.id, handle: who.handle, campaignId, engagementId, answers: kept as unknown as Prisma.InputJsonValue, ipHash },
    });
    await tx.auditLog.create({ data: { action: 'form.submit', entity: 'form', entityId: form.id, detail: { responseId: r.id, affiliateId: affiliate.id, created } } });
    return { ok: true as const, responseId: r.id, newVideoIds };
  });
}
