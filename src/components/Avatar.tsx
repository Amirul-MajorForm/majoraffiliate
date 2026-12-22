'use client';
import { useEffect, useRef, useState } from 'react';
import { initials } from '@/lib/format';

/**
 * Avatar with an initials fallback. Photos come from our saved copy where there is one; if an image
 * still fails (an expired TikTok link not yet replaced), it is hidden so the initials show cleanly.
 */
export function Avatar({ src, name, handle, size = 40 }: { src?: string | null; name?: string | null; handle: string; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const show = src && failed !== src;
  // An image that failed before the page finished loading never reaches onError, so check once here.
  useEffect(() => {
    const el = img.current;
    if (el && src && el.complete && el.naturalWidth === 0) setFailed(src);
  }, [src]);
  return (
    <span className="av" style={{ width: size, height: size, fontSize: Math.round(size * 0.36), position: 'relative' }}>
      <span aria-hidden="true">{initials(name, handle)}</span>
      {show ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={img} src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(src)} style={{ position: 'absolute', inset: 0 }} />
      ) : null}
    </span>
  );
}
