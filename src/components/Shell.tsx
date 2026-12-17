'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from './Icon';

type Nav = { href: string; label: string; icon: IconName; count?: number };

export function Shell({ user, counts, open: openAccess = false, children }: { user: { name: string; email: string; role: string }; counts: { affiliates: number; blacklist: number }; open?: boolean; children: React.ReactNode }) {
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
    { href: '/add', label: 'Add affiliate or videos', icon: 'plus' },
    { href: '/clients', label: 'Clients & campaigns', icon: 'briefcase' },
    { href: '/blacklist', label: 'Blacklist', icon: 'ban', count: counts.blacklist },
  ];
  const admin: Nav[] = [
    { href: '/admin/imports', label: 'Workbook import', icon: 'upload' },
    { href: '/admin/users', label: 'Team & access', icon: 'shield' },
  ];
  const active = (href: string) => path === href || path.startsWith(href + '/') || (href === '/clients' && path.startsWith('/campaigns'));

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

  const item = (n: Nav) => (
    <Link key={n.href} href={n.href} className="sb-item" aria-current={active(n.href) ? 'page' : undefined}>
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
