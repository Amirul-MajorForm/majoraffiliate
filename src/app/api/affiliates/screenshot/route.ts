import { handle, json, requireUser, HttpError } from '@/lib/api';
import { prisma } from '@/lib/db';
import { config } from '@/lib/config';
import { MAX_SCREENSHOT_BYTES, SCREENSHOT_TYPES, readProfileScreenshot, type ScreenshotType } from '@/lib/screenshot';

export const maxDuration = 120;

/** Read one profile screenshot and return the handle it shows. Saves nothing and keeps no copy of the image. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  if (!config.anthropicKey) throw new HttpError(503, 'Screenshot reading is off until ANTHROPIC_API_KEY is added in Railway Variables.');
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'Choose a screenshot.');
  if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) throw new HttpError(400, 'Use a PNG, JPG, WebP or GIF screenshot.');
  if (file.size > MAX_SCREENSHOT_BYTES) throw new HttpError(400, 'Screenshot is over 5 MB.');
  let profile;
  try {
    profile = await readProfileScreenshot(Buffer.from(await file.arrayBuffer()), file.type as ScreenshotType);
  } catch (e) {
    console.error('[screenshot] read failed:', (e as Error).message);
    throw new HttpError(502, (e as Error).message.startsWith('Claude') || (e as Error).message.startsWith('Could not') ? (e as Error).message : 'Could not read this screenshot just now. Try again, or type the handle in.');
  }
  await prisma.auditLog.create({ data: { userId: user.id, action: 'affiliate.screenshot_read', entity: 'affiliate', entityId: null, detail: { handle: profile.handle, isProfile: profile.isProfile } } });
  return json({ profile });
});
