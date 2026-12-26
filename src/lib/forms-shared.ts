// Sign-up forms: question types and answer checks. Shared by the builder, the public page and the server,
// so no Node modules here.
import { z } from 'zod';

export type FieldKind =
  | 'handle' | 'name' | 'whatsapp' | 'address' | 'capability' | 'product' | 'videos' // flow into the app
  | 'short' | 'long' | 'single' | 'multi' | 'dropdown' | 'date'; // kept with the response

export type FormField = { id: string; kind: FieldKind; label: string; help?: string; required: boolean; options?: string[]; image?: string };
export type AnswerValue = string | string[];
export type SavedAnswer = { id: string; label: string; value: AnswerValue };

/** A question's photo: the ID of a file saved by /api/form-images. */
export const FORM_IMAGE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const formImageSrc = (id: string) => `/api/form-images/${id}`;

export const LIVE_OPTION = 'Livestreaming';
export const VIDEO_OPTION = 'Short videos';

type KindInfo = { name: string; label: string; help?: string; goes?: string; options?: string[] };
export const KINDS: Record<FieldKind, KindInfo> = {
  handle: { name: 'TikTok handle', label: 'What is your TikTok handle?', help: 'For example @yourname, or paste your profile link.', goes: 'Finds or creates the creator in Affiliates' },
  name: { name: 'Full name', label: 'Full name', goes: 'Contact details on the creator profile' },
  whatsapp: { name: 'WhatsApp number', label: 'WhatsApp number', help: 'Include the country code, for example +65.', goes: 'WhatsApp button on the creator profile' },
  address: { name: 'Delivery address', label: 'Delivery address', help: 'Where should we send products? Include the postal code.', goes: 'Contact details on the creator profile' },
  capability: { name: 'Livestream / short video', label: 'What are you interested in doing?', options: [LIVE_OPTION, VIDEO_OPTION], goes: 'Capability on the creator tile' },
  product: { name: 'Product interest', label: 'Which products are you interested in?', options: ['Product 1', 'Product 2'], goes: 'Sign-up record for the client' },
  videos: { name: 'TikTok video links', label: 'Paste the links to your TikTok videos', help: 'One link per line.', goes: 'Videos under the client and campaign' },
  short: { name: 'Short answer', label: 'Question' },
  long: { name: 'Paragraph', label: 'Question' },
  single: { name: 'Multiple choice (pick one)', label: 'Question', options: ['Option 1', 'Option 2'] },
  multi: { name: 'Checkboxes (pick many)', label: 'Question', options: ['Option 1', 'Option 2'] },
  dropdown: { name: 'Dropdown', label: 'Question', options: ['Option 1', 'Option 2'] },
  date: { name: 'Date', label: 'Question' },
};
export const LINKED: FieldKind[] = ['handle', 'name', 'whatsapp', 'address', 'capability', 'product', 'videos'];
export const CUSTOM: FieldKind[] = ['short', 'long', 'single', 'multi', 'dropdown', 'date'];
/** Kept only in the restricted contact record, never with the response. */
export const PERSONAL: FieldKind[] = ['name', 'whatsapp', 'address'];
export const hasOptions = (k: FieldKind) => k === 'capability' || k === 'product' || k === 'single' || k === 'multi' || k === 'dropdown';
export const picksMany = (k: FieldKind) => k === 'capability' || k === 'product' || k === 'multi';

export function newField(kind: FieldKind, id: string): FormField {
  const k = KINDS[kind];
  return { id, kind, label: k.label, ...(k.help ? { help: k.help } : {}), required: kind === 'handle', ...(k.options ? { options: [...k.options] } : {}) };
}
export const STARTER_FIELDS: FormField[] = (['handle', 'name', 'whatsapp', 'capability'] as FieldKind[]).map((k) => ({ ...newField(k, k), required: true }));

const Field = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  kind: z.enum([...LINKED, ...CUSTOM] as [FieldKind, ...FieldKind[]]),
  label: z.string().trim().min(1, 'Every question needs a title.').max(300),
  help: z.string().trim().max(500).optional(),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(200)).max(60).optional(),
  image: z.string().regex(FORM_IMAGE_ID).optional(),
});

/** Checks the questions of a form being saved. */
export function parseFields(raw: unknown): { ok: true; fields: FormField[] } | { ok: false; error: string } {
  const r = z.array(Field).min(1).max(40, 'A form can have up to 40 questions.').safeParse(raw);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? 'Some questions are not valid.' };
  const fields = r.data.map((f): FormField => {
    const options = f.kind === 'capability' ? [LIVE_OPTION, VIDEO_OPTION] : hasOptions(f.kind) ? [...new Set(f.options ?? [])] : undefined;
    return { id: f.id, kind: f.kind, label: f.label, ...(f.help ? { help: f.help } : {}), required: f.kind === 'handle' || f.required, ...(options ? { options } : {}), ...(f.image ? { image: f.image } : {}) };
  });
  if (new Set(fields.map((f) => f.id)).size !== fields.length) return { ok: false, error: 'Two questions share the same ID. Remove one and add it again.' };
  if (!fields.some((f) => f.kind === 'handle')) return { ok: false, error: 'The TikTok handle question is needed: it links each answer to a creator.' };
  for (const k of LINKED) if (fields.filter((f) => f.kind === k).length > 1) return { ok: false, error: `"${KINDS[k].name}" can only be asked once.` };
  const empty = fields.find((f) => f.options && !f.options.length);
  if (empty) return { ok: false, error: `Add at least one option to "${empty.label}".` };
  return { ok: true, fields };
}

const LIMIT: Partial<Record<FieldKind, number>> = { handle: 300, name: 200, whatsapp: 60, address: 600, short: 500, long: 5000, videos: 5000 };

/** Checks one submission against the form's questions. Unknown questions are ignored. */
export function checkAnswers(fields: FormField[], raw: Record<string, unknown>): { answers: Record<string, AnswerValue>; errors: Record<string, string> } {
  const answers: Record<string, AnswerValue> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const v = Object.prototype.hasOwnProperty.call(raw, f.id) ? raw[f.id] : undefined;
    if (picksMany(f.kind)) {
      const picked = [...new Set(Array.isArray(v) ? v : [])];
      if (picked.some((x) => typeof x !== 'string' || !f.options?.includes(x))) errors[f.id] = 'Choose from the options shown.';
      else if (f.required && !picked.length) errors[f.id] = 'Choose at least one.';
      else if (picked.length) answers[f.id] = picked as string[];
      continue;
    }
    const s = typeof v === 'string' ? v.trim() : '';
    if (!s) {
      if (f.required) errors[f.id] = 'This question is required.';
      continue;
    }
    if (s.length > (LIMIT[f.kind] ?? 500)) errors[f.id] = 'That answer is too long.';
    else if (hasOptions(f.kind) && !f.options?.includes(s)) errors[f.id] = 'Choose from the options shown.';
    else if (f.kind === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))) errors[f.id] = 'Enter a valid date.';
    else if (f.kind === 'whatsapp' && s.replace(/\D/g, '').length < 7) errors[f.id] = 'Enter a full phone number.';
    else answers[f.id] = s;
  }
  return { answers, errors };
}
