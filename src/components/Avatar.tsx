import { initials } from '@/lib/format';

/** Avatar with an initials fallback. TikTok avatar URLs expire, so the initials sit underneath. */
export function Avatar({ src, name, handle, size = 40 }: { src?: string | null; name?: string | null; handle: string; size?: number }) {
  return (
    <span className="av" style={{ width: size, height: size, fontSize: Math.round(size * 0.36), position: 'relative' }}>
      <span aria-hidden="true">{initials(name, handle)}</span>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" style={{ position: 'absolute', inset: 0 }} />
      ) : null}
    </span>
  );
}
