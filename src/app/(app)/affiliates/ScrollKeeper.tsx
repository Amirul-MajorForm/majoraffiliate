'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/** Remembers the directory scroll position so coming back from a profile lands where you left. */
export function ScrollKeeper() {
  const path = usePathname();
  useEffect(() => {
    const key = `mf-scroll:${path}`;
    const saved = sessionStorage.getItem(key);
    if (saved) requestAnimationFrame(() => window.scrollTo(0, parseInt(saved, 10)));
    let t: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(() => sessionStorage.setItem(key, String(window.scrollY)), 120);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [path]);
  return null;
}
