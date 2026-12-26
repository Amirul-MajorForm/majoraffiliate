// Photos the team adds to form questions, kept in the bucket under forms/.
export const MAX_FORM_IMAGE_BYTES = 5 * 1024 * 1024;
export const formImageKey = (id: string) => `forms/${id}`;

/** Reads the type from the file itself, so nothing but a real image is ever stored or served. */
export function imageType(b: Uint8Array): string | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (/^GIF8[79]a$/.test(text(0, 6))) return 'image/gif';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  return null;
}
