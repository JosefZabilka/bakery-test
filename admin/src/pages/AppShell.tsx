import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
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
  if (area === 'vyroba') return ['Provoz', 'Výroba'];
  if (area === 'produkty') return ['Provoz', 'Produkty'];
  if (area === 'casy-vyzvednuti') return ['Nastavení', 'Časy vyzvednutí'];
  if (area === 'kategorie-webu') return ['Nastavení', 'Kategorie na webu'];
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
    enabled: Boolean(me.data),
    refetchInterval: 30_000,
  });
  const [search, setSearch] = useState('');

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
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = search.trim();
    navigate(q ? `/rezervace?den=tyden&q=${encodeURIComponent(q)}` : '/rezervace');
    setSearch('');
  };

  return (
    <div className={styles.shell}>
      <Sidebar
        action={
          <ButtonLink to="/rezervace/nova" icon="add" fullWidth>
            Nová rezervace
          </ButtonLink>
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
        <p className={styles.section}>PROVOZ</p>
        <NavItem to="/rezervace" icon="receipt_long" label="Rezervace" count={activeToday} countLabel="aktivních dnes" />
        <NavItem to="/vyroba" icon="bakery_dining" label="Výroba" />
        <NavItem to="/produkty" icon="inventory_2" label="Produkty" />
        <p className={styles.section}>NASTAVENÍ</p>
        <NavItem to="/casy-vyzvednuti" icon="schedule" label="Časy vyzvednutí" />
        {me.data.permissions.includes('web.manage') ? <NavItem to="/kategorie-webu" icon="storefront" label="Kategorie na webu" /> : null}
      </Sidebar>
      <div className={styles.main}>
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
