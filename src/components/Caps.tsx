import { Icon } from './Icon';

export function Caps({ live, video }: { live: boolean | null; video: boolean | null }) {
  if (!live && !video) return <span className="cap" title="Not recorded yet">Capability unknown</span>;
  return (
    <>
      {live && video ? (
        <span className="cap"><Icon name="live" size={12} />Live + videos</span>
      ) : live ? (
        <span className="cap"><Icon name="live" size={12} />Livestream</span>
      ) : (
        <span className="cap"><Icon name="video" size={12} />Videos</span>
      )}
    </>
  );
}
