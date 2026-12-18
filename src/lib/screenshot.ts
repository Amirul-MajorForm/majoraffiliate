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

const PROMPT = `This is a screenshot of a TikTok creator's profile page, taken by our team so we can add the creator to our affiliate directory.

Read the creator's account username (the @handle, shown under or near the profile picture, or in the page header). Return it without the @. Copy it character for character: TikTok usernames use letters, numbers, underscores and periods. Do not guess characters that are cut off or unreadable; if you cannot read the whole username, return null for handle and say why in note.

Also return the display name (the larger name, which can contain spaces and emoji) and the follower count exactly as written (for example "12.3K"), or null if not shown.

Set is_tiktok_profile to false if the image is not a TikTok profile page, and use note to say what it shows instead. Keep note to one short sentence, or null when there is nothing to add.`;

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
  const res = await client.beta.messages.parse({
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
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to read this image. Type the handle in instead.');
  if (!res.parsed_output) throw new Error('Could not read this screenshot. Type the handle in instead.');
  return toProfile(res.parsed_output);
}
