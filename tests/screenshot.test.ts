import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const parse = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { parse } };
  },
}));

import { toProfile } from '@/lib/screenshot';
import { POST } from '@/app/api/affiliates/screenshot/route';
import { resetDb, makeUser } from './helpers';

function upload(cookie: string, file: File | null) {
  const form = new FormData();
  if (file) form.set('file', file);
  return new Request('http://localhost:3000/api/affiliates/screenshot', { method: 'POST', headers: { cookie }, body: form });
}
const png = (bytes = 10) => new File([new Uint8Array(bytes)], 'shot.png', { type: 'image/png' });
const answer = (o: Partial<Record<string, unknown>> = {}) => ({ stop_reason: 'end_turn', parsed_output: { is_tiktok_profile: true, handle: 'Demo.Creator_1', display_name: ' Demo 🌸 ', followers_text: '12.3K', note: null, ...o } });

describe('screenshot reading', () => {
  beforeEach(async () => {
    await resetDb();
    parse.mockReset();
    process.env.ANTHROPIC_API_KEY = 'test-key';
  });
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it('cleans the handle the same way as typed input', () => {
    expect(toProfile(answer({ handle: '@Demo.Creator_1' }).parsed_output).handle).toBe('demo.creator_1');
    const bad = toProfile(answer({ handle: 'not a handle!' }).parsed_output);
    expect(bad.handle).toBeNull();
    expect(bad.note).toMatch(/not a valid TikTok username/);
  });

  it('returns the handle read from the screenshot and sends the image to the model', async () => {
    const { cookie } = await makeUser();
    parse.mockResolvedValue(answer());
    const res = await POST(upload(cookie, png()), undefined as never);
    expect(res.status).toBe(200);
    const { profile } = await res.json();
    expect(profile).toMatchObject({ handle: 'demo.creator_1', displayName: 'Demo 🌸', followersText: '12.3K', isProfile: true });
    const call = parse.mock.calls[0][0];
    expect(call.model).toBe('claude-opus-5-5');
    expect(call.messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/png' } });
  });

  it('is off without a key and refuses bad files', async () => {
    const { cookie } = await makeUser();
    delete process.env.ANTHROPIC_API_KEY;
    expect((await POST(upload(cookie, png()), undefined as never)).status).toBe(503);
    process.env.ANTHROPIC_API_KEY = 'test-key';
    expect((await POST(upload(cookie, null), undefined as never)).status).toBe(400);
    expect((await POST(upload(cookie, new File(['x'], 'a.pdf', { type: 'application/pdf' })), undefined as never)).status).toBe(400);
    expect((await POST(upload(cookie, png(5 * 1024 * 1024 + 1)), undefined as never)).status).toBe(400);
    expect(parse).not.toHaveBeenCalled();
  });

  it('gives a plain message when the model fails or declines', async () => {
    const { cookie } = await makeUser();
    parse.mockRejectedValueOnce(new Error('overloaded'));
    let res = await POST(upload(cookie, png()), undefined as never);
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/busy right now/);
    parse.mockResolvedValueOnce({ stop_reason: 'refusal', parsed_output: null });
    res = await POST(upload(cookie, png()), undefined as never);
    expect((await res.json()).error).toMatch(/declined/);
  });

  it('says which setting to fix when the API call fails', async () => {
    const { explain } = await import('@/lib/screenshot');
    const apiErr = (status: number, message: string) => Object.assign(new Error(message), { status });
    expect(explain(apiErr(401, '401 invalid x-api-key'))).toMatch(/ANTHROPIC_API_KEY .* not valid/);
    expect(explain(apiErr(400, '400 Your credit balance is too low'))).toMatch(/no credit/);
    expect(explain(apiErr(429, '429 rate limited'))).toMatch(/rate limit/);
    expect(explain(new Error('socket hang up'))).toMatch(/Try again, or type the handle in/);
  });

  it('tells the model how to read a LIVE profile card', async () => {
    const { cookie } = await makeUser();
    await POST(upload(cookie, png()), undefined as never);
    const sent = JSON.stringify(parse.mock.calls.at(-1));
    expect(sent).toMatch(/LIVE/);
    expect(sent).toMatch(/smaller grey/);
  });
});
