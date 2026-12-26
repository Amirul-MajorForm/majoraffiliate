import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { proxy } from '@/proxy';
import { checkAnswers, newField, parseFields, STARTER_FIELDS, type FieldKind, type FormField } from '@/lib/forms-shared';
import { FORM_LIMITS } from '@/lib/forms';
import { parseHandleInput, tidyHandleAnswer } from '@/lib/tiktok';
import { mergeAffiliates } from '@/lib/affiliates';
import { ctx, makeAffiliate, makeUser, req, resetDb } from './helpers';

vi.mock('@/lib/jobs', async (orig) => ({ ...(await orig<typeof import('@/lib/jobs')>()), kick: vi.fn() }));
import { POST as create } from '@/app/api/forms/route';
import { DELETE, PATCH, PUT } from '@/app/api/forms/[id]/route';
import { PATCH as decide } from '@/app/api/forms/responses/[id]/route';
import { POST as photoPOST } from '@/app/api/form-images/route';
import { GET as photoGET } from '@/app/api/form-images/[id]/route';
import { setStoreForTests } from '@/lib/storage';
import { POST as submit } from '@/app/api/f/[token]/route';

const F = (kind: FieldKind, extra: Partial<FormField> = {}) => ({ ...newField(kind, kind), ...extra });
const FIELDS = [F('handle'), F('name'), F('whatsapp'), F('address'), F('capability'), F('product', { options: ['Fixture Balm', 'Fixture Oil'] }), F('videos'), F('short', { label: 'Shirt size' })];
const ANSWERS = { handle: '@Fx.Form', name: 'Fixture Person', whatsapp: '+00 000 0000', address: '1 Fixture Street', capability: ['Short videos'], product: ['Fixture Balm'], short: 'M' };
const send = (token: string, answers: unknown, extra: object = {}, ip = '10.0.0.1') =>
  submit(req(`/api/f/${token}`, { body: { answers, ...extra }, headers: { 'x-forwarded-for': ip } }), { params: Promise.resolve({ token }) });

let cookie: string;
async function setup(over: object = {}) {
  const client = await prisma.client.create({ data: { name: 'Form Client' } });
  const res = await create(req('/api/forms', { cookie, body: { title: 'Fixture sign-up', clientId: client.id, campaign: 'Launch', fields: FIELDS, ...over } }), undefined as never);
  expect(res.status).toBe(201);
  const { id, token } = await res.json();
  return { id: id as string, token: token as string, client };
}
beforeEach(async () => { await resetDb(); ({ cookie } = await makeUser('MEMBER')); });

describe('messy usernames', () => {
  const clean = (s: string) => { const p = parseHandleInput(tidyHandleAnswer(s)); return p.ok ? p.handle : null; };
  it.each(['@Fx.One', '@ fx.one', '@@fx.one', 'fx.one.', '"fx.one"', '\u200bfx.one', 'TikTok: @fx.one', 'tiktok - fx.one', 'My handle is @fx.one', 'fx.one (main account)', 'https://www.tiktok.com/@fx.one?_t=abc&_r=1', 'Here: tiktok.com/@fx.one', 'https://www.tiktok.com/@fx.one/video/7000000000000000001'])('%s', (s) => expect(clean(s)).toBe('fx.one'));
  it.each(['fx one', '@fx.one / @fx.two', 'IG: @fx.one', 'https://www.instagram.com/fx.one', 'instagram.com/fx.one', 'fx@example.com', ''])('does not guess: %s', (s) => expect(clean(s)).toBeNull());
  it('leaves short links for the server to open', () => expect(tidyHandleAnswer('me: https://vt.tiktok.com/ZSabcde/')).toBe('https://vt.tiktok.com/ZSabcde/'));
});

describe('form questions', () => {
  it('needs a handle question, no repeats of linked questions, and options where they apply', () => {
    expect(parseFields(STARTER_FIELDS).ok).toBe(true);
    expect(parseFields([F('short')])).toMatchObject({ ok: false });
    expect(parseFields([F('handle'), F('name'), { ...F('name'), id: 'x' }])).toMatchObject({ ok: false });
    expect(parseFields([F('handle'), F('single', { options: [] })])).toMatchObject({ ok: false });
  });
  it('checks answers against the questions', () => {
    const fields = [F('handle'), F('single', { required: true }), F('date'), F('multi')];
    expect(Object.keys(checkAnswers(fields, {}).errors)).toEqual(['handle', 'single']);
    expect(Object.keys(checkAnswers(fields, { handle: 'a', single: 'Other', date: 'soon', multi: ['nope'] }).errors)).toEqual(['single', 'date', 'multi']);
    expect(checkAnswers(fields, { handle: ' a ', single: 'Option 1', extra: 'x' })).toEqual({ answers: { handle: 'a', single: 'Option 1' }, errors: {} });
  });
});

describe('question photos', () => {
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const upload = (bytes: Uint8Array, c?: string) => {
    const form = new FormData();
    form.append('file', new File([bytes as BlobPart], 'x.jpg', { type: 'image/jpeg' }));
    return photoPOST(new Request('http://localhost:3000/api/form-images', { method: 'POST', body: form, headers: c ? { cookie: c } : {} }), undefined as never);
  };
  afterEach(() => setStoreForTests(undefined));

  it('saves real images for signed-in people, and shows them to anyone with the form', async () => {
    const files = new Map<string, string>();
    setStoreForTests({ put: async (k, _b, t) => void files.set(k, t), signedUrl: async (k) => `https://bucket.test/${k}`, remove: async () => {} });
    expect((await upload(jpg)).status).toBe(401);
    expect((await upload(new TextEncoder().encode('<svg onload="x"/>'), cookie)).status).toBe(400);
    const { id } = await (await upload(jpg, cookie)).json();
    expect([...files]).toEqual([[`forms/${id}`, 'image/jpeg']]);
    const res = await photoGET(req(`/api/form-images/${id}`), ctx(id));
    expect(res.headers.get('location')).toBe(`https://bucket.test/forms/${id}`);
    expect((await photoGET(req('/api/form-images/x'), ctx('../videos/1.mp4'))).status).toBe(404);
    const made = await setup({ fields: [F('handle', { image: id })] });
    expect((await prisma.form.findUniqueOrThrow({ where: { id: made.id } })).fields).toMatchObject([{ kind: 'handle', image: id }]);
    expect(parseFields([F('handle', { image: 'https://evil.test/x.png' })]).ok).toBe(false);
  });

  it('says so when no bucket is connected', async () => {
    setStoreForTests(null);
    expect((await upload(jpg, cookie)).status).toBe(503);
  });
});

describe('sign-up forms', () => {
  it('needs a login to make or change a form, but the public page is open', async () => {
    const { id, token } = await setup();
    expect((await create(req('/api/forms', { body: { title: 'x', fields: FIELDS } }), undefined as never)).status).toBe(401);
    expect((await PUT(req(`/api/forms/${id}`, { method: 'PUT', body: {} }), ctx(id))).status).toBe(401);
    expect(proxy(new NextRequest(`http://localhost:3000/f/${token}`)).headers.get('location')).toBeNull();
    expect(proxy(new NextRequest('http://localhost:3000/forms')).headers.get('location')).toContain('/login');
  });

  it('sends an answer into the directory, client, campaign and contact details', async () => {
    const { token, client } = await setup();
    const res = await send(token, { ...ANSWERS, videos: 'https://www.tiktok.com/@fx.form/video/7000000000000000001\nhttps://www.tiktok.com/@someone.else/video/7000000000000000002' });
    expect(await res.json()).toEqual({ ok: true });
    const a = await prisma.affiliate.findUniqueOrThrow({ where: { handle: 'fx.form' }, include: { recruitments: true, contacts: true, engagements: { include: { campaign: true } }, videos: true } });
    expect(a).toMatchObject({ source: 'form', canVideo: true, canLivestream: false });
    expect(a.nextRefreshAt).not.toBeNull();
    expect(a.recruitments).toMatchObject([{ clientId: client.id, drive: 'Fixture sign-up', approval: 'PENDING', productInterest: 'Fixture Balm' }]);
    expect(a.contacts).toMatchObject([{ realName: 'Fixture Person', whatsapp: '+00 000 0000', address: '1 Fixture Street' }]);
    expect(a.engagements).toMatchObject([{ campaign: { name: 'Launch', clientId: client.id }, approval: 'PENDING', status: 'CONTENT_POSTED' }]);
    expect(a.videos.map((v) => v.videoId)).toEqual(['7000000000000000001']);
    // Personal details stay out of the stored response and the audit log.
    const stored = JSON.stringify([await prisma.formResponse.findMany(), await prisma.auditLog.findMany()]);
    expect(stored).toContain('Shirt size');
    for (const secret of ['Fixture Person', '000 0000', 'Fixture Street', '10.0.0.1']) expect(stored).not.toContain(secret);
  });

  it('updates the same creator on a second answer and keeps the decision and existing data', async () => {
    const { token } = await setup();
    const a = await makeAffiliate('fx.form', { canVideo: false, displayName: 'Kept' });
    await send(token, ANSWERS);
    const r = await prisma.formResponse.findFirstOrThrow();
    expect((await decide(req(`/api/forms/responses/${r.id}`, { method: 'PATCH', cookie, body: { approval: 'APPROVED' } }), ctx(r.id))).status).toBe(200);
    await send(token, { ...ANSWERS, product: ['Fixture Oil'] });
    expect(await prisma.affiliate.findMany()).toMatchObject([{ id: a.id, canVideo: false, canLivestream: false, displayName: 'Kept' }]);
    expect(await prisma.recruitmentRecord.findMany()).toMatchObject([{ approval: 'APPROVED', productInterest: 'Fixture Oil' }]);
    expect(await prisma.engagement.findMany()).toMatchObject([{ approval: 'APPROVED', status: 'SHORTLISTED' }]);
    expect(await prisma.formResponse.count()).toBe(2);
  });

  it('records a blacklisted creator without adding them to the campaign, and does not tell them', async () => {
    const { token } = await setup();
    await makeAffiliate('fx.form', { isBlacklisted: true, blacklistReason: 'Fixture reason' });
    const res = await send(token, { ...ANSWERS, videos: 'https://www.tiktok.com/@fx.form/video/7000000000000000001' });
    expect(await res.json()).toEqual({ ok: true });
    expect(await prisma.engagement.count()).toBe(0);
    expect(await prisma.trackedVideo.count()).toBe(0);
    expect(await prisma.formResponse.count()).toBe(1);
  });

  it('creates one creator when the same handle is sent twice at once', async () => {
    const { token } = await setup();
    const res = await Promise.all([send(token, ANSWERS), send(token, ANSWERS)]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.affiliate.count()).toBe(1);
  });

  it('rejects bad answers, closed forms, bots and floods', async () => {
    const { id, token } = await setup();
    const bad = await send(token, { handle: 'not a handle' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).errors).toHaveProperty('handle');
    await send(token, ANSWERS, { website: 'spam' });
    expect(await prisma.affiliate.count()).toBe(0);
    for (let i = 0; i < FORM_LIMITS.perPersonPerHour; i++) await send(token, ANSWERS);
    expect((await send(token, ANSWERS)).status).toBe(429);
    expect((await send(token, ANSWERS, {}, '10.0.0.2')).status).toBe(200);
    await PATCH(req(`/api/forms/${id}`, { method: 'PATCH', cookie, body: { open: false } }), ctx(id));
    expect((await send(token, ANSWERS, {}, '10.0.0.3')).status).toBe(410);
    expect((await send('nope', ANSWERS)).status).toBe(404);
    expect((await DELETE(req(`/api/forms/${id}`, { method: 'DELETE', cookie }), ctx(id))).status).toBe(409);
  });

  it('matches a typed campaign by name, and works with no client', async () => {
    const { id, client } = await setup();
    await PUT(req(`/api/forms/${id}`, { method: 'PUT', cookie, body: { title: 'x', clientId: client.id, campaign: ' launch ', fields: FIELDS } }), ctx(id));
    expect(await prisma.campaign.count()).toBe(1);
    expect((await create(req('/api/forms', { cookie, body: { title: 'x', campaign: 'No client', fields: FIELDS } }), undefined as never)).status).toBe(400);
    const open = await (await create(req('/api/forms', { cookie, body: { title: 'Open', fields: FIELDS } }), undefined as never)).json();
    expect((await send(open.token, ANSWERS)).status).toBe(200);
    expect(await prisma.recruitmentRecord.findFirst()).toMatchObject({ clientId: null, drive: 'Open' });
  });

  it('keeps answers with the creator when two profiles are merged', async () => {
    const { token } = await setup();
    await send(token, ANSWERS);
    const drop = await prisma.affiliate.findFirstOrThrow();
    const keep = await makeAffiliate('fx.keep');
    await mergeAffiliates(keep.id, drop.id);
    expect(await prisma.formResponse.findFirst()).toMatchObject({ affiliateId: keep.id });
  });
});
