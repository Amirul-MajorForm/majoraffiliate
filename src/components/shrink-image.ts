'use client';
/** Shrinks a photo in the browser to a JPEG. Falls back to the original file if the browser can't read it. */
export async function shrinkImage(file: File, maxEdge: number): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#fff'; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9))) ?? file;
  } catch {
    return file;
  }
}
