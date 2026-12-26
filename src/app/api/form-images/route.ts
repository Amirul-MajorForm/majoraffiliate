import { randomUUID } from 'node:crypto';
import { handle, HttpError, json, requireUser } from '@/lib/api';
import { formImageKey, imageType, MAX_FORM_IMAGE_BYTES } from '@/lib/form-images';
import { getStore } from '@/lib/storage';

/** Save a photo for a form question. The form keeps only its ID. */
export const POST = handle(async (req) => {
  await requireUser(req);
  const store = getStore();
  if (!store) throw new HttpError(503, 'Photos need the storage bucket, which is not connected.');
  const file = (await req.formData().catch(() => null))?.get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'Choose a photo.');
  if (file.size > MAX_FORM_IMAGE_BYTES) throw new HttpError(400, 'Photo is over 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageType(bytes);
  if (!type) throw new HttpError(400, 'Use a JPG, PNG, WebP or GIF photo.');
  const id = randomUUID();
  await store.put(formImageKey(id), bytes, type);
  return json({ id }, 201);
});
