'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from './Icon';
import { TILE_DRAG_TYPE } from './drag';
import { api } from './client-fetch';

type Nav = { href: string; label: string; icon: IconName; count?: number };

export function Shell({ user, counts, open: openAccess = false, children }: { user: { name: string; email: string; role: string }; counts: { affiliates: number; preferred: number; blacklist: number }; open?: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => setDark(document.documentElement.dataset.theme === 'dark'), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const work: Nav[] = [
    { href: '/affiliates', label: 'Affiliates', icon: 'users', count: counts.affiliates },
    { href: '/preferred', label: 'Preferred', icon: 'star', count: counts.preferred },
    { href: '/add', label: 'Add affiliate or videos', icon: 'plus' },
    { href: '/forms', label: 'Forms', icon: 'form' },
    { href: '/responses', label: 'Responses', icon: 'list' },
    { href: '/clients', label: 'Clients', icon: 'briefcase' },
    { href: '/campaigns', label: 'Campaigns', icon: 'flag' },
    { href: '/blacklist', label: 'Blacklist', icon: 'ban', count: counts.blacklist },
  ];
  const admin: Nav[] = [
    { href: '/admin/imports', label: 'Workbook import', icon: 'upload' },
    { href: '/admin/jobs', label: 'Background jobs', icon: 'refresh' },
    { href: '/admin/users', label: 'Team & access', icon: 'shield' },
  ];
  const active = (href: string) => path === href || path.startsWith(href + '/');

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    if (next) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try { localStorage.setItem('mf-theme', next ? 'dark' : 'light'); } catch {}
  }
  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  // Preferred accepts creator tiles dragged from the directory.
  const [over, setOver] = useState(false);
  const [flash, setFlash] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(TILE_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: async (e: React.DragEvent) => {
      setOver(false);
      const raw = e.dataTransfer.getData(TILE_DRAG_TYPE);
      if (!raw) return;
      e.preventDefault();
      const { id, handle } = JSON.parse(raw) as { id: string; handle: string };
      try {
        await api(`/api/affiliates/${id}`, { method: 'PATCH', body: { preferred: true } });
        setFlash({ text: `@${handle} added to Preferred` });
        router.refresh();
      } catch {
        setFlash({ text: `Couldn't add @${handle}`, bad: true });
      }
    },
  };

  const item = (n: Nav) => (
    <Link
      key={n.href}
      href={n.href}
      className={`sb-item${n.href === '/preferred' ? ' sb-drop' : ''}${n.href === '/preferred' && over ? ' over' : ''}`}
      aria-current={active(n.href) ? 'page' : undefined}
      {...(n.href === '/preferred' ? dropProps : {})}
    >
      <Icon name={n.icon} />
      <span>{n.label}</span>
      {n.count != null && !active(n.href) ? <span className="sb-count">{n.count}</span> : null}
    </Link>
  );

  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <div className="sb-scrim" onClick={() => setOpen(false)} />
      <nav className="sidebar" aria-label="Main">
        <div className="sb-logo"><span className="sb-mark">A</span>MajorForm <span>Affiliates</span></div>
        <div className="sb-label">Work</div>
        {work.map(item)}
        {flash ? <div className={`sb-flash${flash.bad ? ' bad' : ''}`} role="status">{flash.text}</div> : null}
        {user.role === 'ADMIN' ? (<><div className="sb-label">Admin</div>{admin.map(item)}</>) : null}
        <div className="sb-foot">
          <button className="sb-item" onClick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'} />{dark ? 'Light theme' : 'Dark theme'}</button>
          {openAccess ? null : <button className="sb-item" onClick={logout}><Icon name="logout" />Sign out</button>}
          <div className="sb-user">
            <span className="av" style={{ width: 28, height: 28, fontSize: 11 }}>{user.name.slice(0, 2).toUpperCase()}</span>
            <div style={{ minWidth: 0 }}>
              <div className="ellipsis">{user.name}</div>
              <small>{openAccess ? 'Login is off' : user.role === 'ADMIN' ? 'Admin' : 'Member'}</small>
            </div>
          </div>
        </div>
      </nav>
      <div className="main">
        <button className="btn icon menu-btn" style={{ position: 'fixed', top: 10, left: 12, zIndex: 21 }} aria-label="Open menu" onClick={() => setOpen(true)}>
          <Icon name="menu" />
        </button>
        {children}
      </div>
    </div>
  );
}

export function PageHeader({ title, sub, crumbs, children }: { title: React.ReactNode; sub?: React.ReactNode; crumbs?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="hdr">
      <div className="menu-btn" style={{ width: 32, height: 32 }} aria-hidden="true" />
      <div className="hdr-title">
        {crumbs ? <div className="crumbs">{crumbs}</div> : null}
        <h1 className="ellipsis">{title}</h1>
        {sub ? <div className="hdr-sub">{sub}</div> : null}
      </div>
      {children}
    </header>
  );
}
