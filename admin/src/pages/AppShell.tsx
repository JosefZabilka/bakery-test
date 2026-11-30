import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '../api/client';
import type { ReservationList } from '../api/types';
import { useLogout, useMe } from '../auth/auth';
import { longDate, pragueToday, shortDate } from '../lib/format';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { NavItem } from '../ui/NavItem';
import { Sidebar } from '../ui/Sidebar';
import { NAV, navFor } from './nav';
import { SkeletonRows } from '../ui/Skeleton';
import styles from './AppShell.module.css';

/** Breadcrumb of the top bar (R01 «Provoz › Rezervace», R06 «Provoz › Rezervace › 2472»). */
export function crumbs(pathname: string): string[] {
  const [area, sub, extra] = pathname.split('/').filter(Boolean);
  if (area === 'rezervace') {
    if (sub === 'nova') return ['Provoz', 'Rezervace', 'Nová rezervace'];
    if (sub && extra === 'upravit') return ['Provoz', 'Rezervace', `#${sub}`, 'Upravit'];
    if (sub) return ['Provoz', 'Rezervace', `#${sub}`];
    return ['Provoz', 'Rezervace'];
  }
  if (area === 'zakaznici' && sub) return ['Provoz', 'Zákazníci', 'Zákazník'];
  if (area === 'produkty' && sub === 'kategorie') return ['Provoz', 'Produkty', 'Kategorie'];
  if (area === 'kategorie-webu') return ['Nastavení', 'Kategorie na webu'];
  if (area === 'nastaveni') {
    const page = NAV.find((n) => n.to === `/nastaveni/${sub ?? ''}`);
    return page ? ['Nastavení', page.label] : ['Nastavení'];
  }
  if (area === 'vyroba' && sub === 'dilna') return ['Provoz', 'Výroba', 'Režim pro dílnu'];
  const entry = NAV.find((n) => n.to === `/${area ?? ''}`);
  if (entry) return [entry.section === 'PROVOZ' ? 'Provoz' : 'Nastavení', entry.label];
  return ['Administrace'];
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** Signed-in layout: sidebar with the live phase 1 items (later phases add theirs), top bar, content. */
export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const location = useLocation();
  const navigate = useNavigate();
  const today = pragueToday();
  // Same query as the Rezervace "Dnes" tab, so both share one cache entry.
  const todayList = useQuery({
    queryKey: ['reservations', 'list', today, 'day', ''],
    queryFn: () => api.get<ReservationList>(`/admin/reservations?date=${today}&range=day`),
    enabled: Boolean(me.data?.permissions.includes('reservations.view')),
    refetchInterval: 30_000,
  });
  const [search, setSearch] = useState('');
  // The drawer belongs to the page it was opened on, so any navigation closes it.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawer = drawerPath === location.pathname;
  const setDrawer = (open: boolean) => setDrawerPath(open ? location.pathname : null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!drawer) return undefined;
    drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerPath(null);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer]);

  if (me.isPending) {
    return (
      <main className={styles.loading}>
        <SkeletonRows rows={4} />
      </main>
    );
  }
  if (me.isError) {
    return (
      <main className={styles.loading}>
        <Alert title="Administraci se nepodařilo načíst">
          {me.error.message}{' '}
          <Button variant="text" onClick={() => void me.refetch()}>
            Zkusit znovu
          </Button>
        </Alert>
      </main>
    );
  }
  if (!me.data) return <Navigate to="/prihlaseni" replace state={{ from: location.pathname }} />;

  const counts = todayList.data?.counts;
  const activeToday = counts ? counts.new + counts.confirmed : undefined;
  const path = crumbs(location.pathname);
  const nav = navFor(me.data.permissions);
  const canCreate = me.data.permissions.includes('reservations.manage');
  // Mobile top bar (KM/SM): menu on top-level pages, back arrow on details (list filters kept).
  const segments = location.pathname.split('/').filter(Boolean);
  const backTo = segments.length > 1 && segments[0] !== 'kit' ? (segments[0] === 'zakaznici' ? `/zakaznici${location.search}` : `/${segments[0] ?? ''}`) : null;
  const mobileTitle = segments[0] === 'zakaznici' && segments[1] ? 'Zákazník' : (path[path.length - 1] ?? 'Administrace');
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = search.trim();
    navigate(q ? `/rezervace?den=tyden&q=${encodeURIComponent(q)}` : '/rezervace');
    setSearch('');
  };

  return (
    <div className={styles.shell}>
      {drawer ? <div className={styles.scrim} onClick={() => setDrawer(false)} aria-hidden="true" /> : null}
      <div ref={drawerRef} className={`${styles.sidebarWrap} ${drawer ? styles.drawerOpen : ''}`} id="admin-nav" role={drawer ? 'dialog' : undefined} aria-modal={drawer ? true : undefined} aria-label={drawer ? 'Menu administrace' : undefined}>
      <Sidebar
        action={
          canCreate ? (
            <ButtonLink to="/rezervace/nova" icon="add" fullWidth>
              Nová rezervace
            </ButtonLink>
          ) : undefined
        }
        footer={
          <div className={styles.user}>
            <span className={styles.avatar} aria-hidden="true">
              {initials(me.data.name)}
            </span>
            <span className={styles.userText}>
              <span className="t-body-strong">{me.data.name}</span>
              <span className="t-small t-muted">{me.data.role.name}</span>
            </span>
            <button type="button" className={styles.logout} aria-label="Odhlásit se" disabled={logout.isPending} onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/prihlaseni') })}>
              <Icon name="logout" />
            </button>
          </div>
        }
      >
        {(['PROVOZ', 'NASTAVENÍ'] as const).map((section) => {
          const items = nav.filter((n) => n.section === section);
          if (items.length === 0) return null;
          return (
            <div key={section} className={styles.group}>
              <p className={styles.section}>{section}</p>
              {items.map((n) =>
                n.to === '/rezervace' ? (
                  <NavItem key={n.to} to={n.to} icon={n.icon} label={n.label} count={activeToday} countLabel="aktivních dnes" />
                ) : (
                  <NavItem key={n.to} to={n.to} icon={n.icon} label={n.label} />
                ),
              )}
            </div>
          );
        })}
      </Sidebar>
      </div>
      <div className={styles.main}>
        <header className={styles.mobileBar}>
          {backTo ? (
            <Link to={backTo} className={styles.barButton} aria-label="Zpět">
              <Icon name="arrow_back" />
            </Link>
          ) : (
            <button ref={menuButton} type="button" className={styles.barButton} aria-label="Menu" aria-expanded={drawer} aria-controls="admin-nav" onClick={() => setDrawer(true)}>
              <Icon name="menu" />
            </button>
          )}
          <span className={styles.barTitle}>{mobileTitle}</span>
        </header>
        <header className={styles.topbar}>
          <nav aria-label="Drobečková navigace" className={styles.crumbs}>
            <ol>
              {path.map((c, i) => (
                <li key={`${c}-${i}`} aria-current={i === path.length - 1 ? 'page' : undefined}>
                  {i > 0 ? <Icon name="chevron_right" size={16} className={styles.crumbSep} /> : null}
                  {i === 1 && path.length > 2 ? <Link to={`/${location.pathname.split('/')[1] ?? ''}`}>{c}</Link> : <span>{c}</span>}
                </li>
              ))}
            </ol>
          </nav>
          <form role="search" className={styles.search} onSubmit={submitSearch}>
            <Icon name="search" className={styles.searchIcon} />
            <input type="search" aria-label="Hledat rezervaci" placeholder="Hledat rezervaci, jméno, telefon" value={search} onChange={(e) => setSearch(e.target.value)} />
          </form>
          <span className={styles.date} title={longDate(today)}>
            {shortDate(today)} {today.slice(0, 4)}
          </span>
        </header>
        <main className={styles.content}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
