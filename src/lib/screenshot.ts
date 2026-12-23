import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod/v4';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { config } from './config';
import { normalizeHandle } from './tiktok';

export const SCREENSHOT_MODEL = 'claude-opus-5-5';
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type ScreenshotType = (typeof SCREENSHOT_TYPES)[number];

const Profile = z.object({
  is_tiktok_profile: z.boolean(),
  handle: z.string().nullable(),
  display_name: z.string().nullable(),
  followers_text: z.string().nullable(),
  note: z.string().nullable(),
});

export type ScreenshotProfile = {
  isProfile: boolean;
  handle: string | null;
  displayName: string | null;
  followersText: string | null;
  note: string | null;
};

const PROMPT = `This is a screenshot from TikTok, taken by our team so we can add the creator to our affiliate directory. It is usually one of:
- a creator's profile page, where the username is shown as @username under or near the profile picture or in the page header; or
- the profile card that slides up when you tap a creator during a TikTok LIVE: a large round photo, the display name in large bold text, and directly underneath it the username in smaller grey text (with no @), then the follower count.

Return the creator's username (the account handle), without any @. On a LIVE card it is the smaller grey line under the bold name, not the bold name and not the name in the top-left corner of the stream: for example, if the bold name is "Rachelle" and the grey line under it is "jigglyrach", the username is "jigglyrach". The username can differ completely from the display name. Copy it character for character: TikTok usernames use only letters, numbers, underscores and periods. Do not guess characters that are cut off or unreadable; if you cannot read the whole username, return null for handle and say why in note.

Also return the display name (the larger name, which can contain spaces and emoji) and the follower count exactly as written (for example "12.3K" or "1,239"), or null if not shown.

Set is_tiktok_profile to true for a profile page or a LIVE profile card. Set it to false only if the image shows no TikTok creator profile at all, and use note to say what it shows instead. Keep note to one short sentence, or null when there is nothing to add.`;

/** Turns the model's answer into a clean result. The handle goes through the same cleaning as typed input. */
export function toProfile(raw: z.infer<typeof Profile>): ScreenshotProfile {
  const handle = raw.handle ? normalizeHandle(raw.handle) : null;
  return {
    isProfile: raw.is_tiktok_profile,
    handle,
    displayName: raw.display_name?.trim() || null,
    followersText: raw.followers_text?.trim() || null,
    note: raw.handle && !handle ? `Read "${raw.handle}", which is not a valid TikTok username. Type it in by hand.` : raw.note?.trim() || null,
  };
}

/** Reads one profile screenshot with Claude. The image is sent to Anthropic and not stored by this app. */
export async function readProfileScreenshot(image: Buffer, mediaType: ScreenshotType): Promise<ScreenshotProfile> {
  if (!config.anthropicKey) throw new Error('Screenshot reading is off until ANTHROPIC_API_KEY is added in Railway Variables.');
  const client = new Anthropic({ apiKey: config.anthropicKey, maxRetries: 2, timeout: 90_000 });
  let res;
  try {
    res = await client.beta.messages.parse({
    model: SCREENSHOT_MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(Profile) },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image.toString('base64') } },
          { type: 'text', text: PROMPT },
        ],
      },
    ],
    });
  } catch (e) {
    throw new Error(explain(e));
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to read this image. Type the handle in instead.');
  if (!res.parsed_output) throw new Error('Could not read this screenshot. Type the handle in instead.');
  return toProfile(res.parsed_output);
}

/**
 * A plain reason for a failed call, so the team can fix it themselves (most are settings in
 * Railway or the Anthropic Console, not a problem with the screenshot). Starts with "Could not"
 * so the route passes it through.
 */
export function explain(e: unknown): string {
  const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : undefined;
  const msg = (e as Error)?.message ?? '';
  if (status === 401) return 'Could not read screenshots: the ANTHROPIC_API_KEY in Railway Variables is not valid. Make a new key in the Anthropic Console and paste it in again.';
  if (status === 403) return 'Could not read screenshots: this Anthropic API key is not allowed to use the model. Check the key\'s workspace in the Anthropic Console.';
  if (/credit balance|billing|purchase credits/i.test(msg)) return 'Could not read screenshots: the Anthropic account has no credit left. Add credit under Billing in the Anthropic Console.';
  if (status === 404) return 'Could not read screenshots: the model was not found for this API key.';
  if (status === 429) return 'Could not read screenshots: Anthropic rate limit reached. Wait a minute and try again.';
  if (status === 529 || /overloaded/i.test(msg)) return 'Could not read screenshots: Claude is busy right now. Try again in a minute.';
  if (status === 400) return `Could not read this screenshot: ${msg.replace(/^\d{3}\s*/, '').slice(0, 200)}`;
  if (/APIConnection/.test((e as Error)?.name ?? '') || /fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg)) return 'Could not reach Anthropic from the server. Try again in a minute.';
  return 'Could not read this screenshot just now. Try again, or type the handle in.';
}
