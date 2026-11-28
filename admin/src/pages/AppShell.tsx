import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useLogout, useMe } from '../auth/auth';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { NavItem } from '../ui/NavItem';
import { Sidebar } from '../ui/Sidebar';
import { SkeletonRows } from '../ui/Skeleton';
import styles from './AppShell.module.css';

/** Signed-in layout: sidebar with the live phase 1 items (later phases add theirs) + content. */
export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const location = useLocation();
  const navigate = useNavigate();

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
            <span className={styles.userText}>
              <span className="t-body-strong">{me.data.name}</span>
              <span className="t-small t-secondary">{me.data.role.name}</span>
            </span>
            <Button variant="text" icon="logout" aria-label="Odhlásit se" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/prihlaseni') })} loading={logout.isPending}>
              <span className="visually-hidden">Odhlásit se</span>
            </Button>
          </div>
        }
      >
        <p className={styles.section}>Provoz</p>
        <NavItem to="/rezervace" icon="receipt_long" label="Rezervace" />
        <NavItem to="/vyroba" icon="bakery_dining" label="Výroba" />
        <NavItem to="/produkty" icon="inventory_2" label="Produkty" />
        <p className={styles.section}>Nastavení</p>
        <NavItem to="/casy-vyzvednuti" icon="schedule" label="Časy vyzvednutí" />
      </Sidebar>
      <main className={styles.content}>
        <Outlet />
      </main>
    </div>
  );
}
