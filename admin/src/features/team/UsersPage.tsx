import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { relativeMoment } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge, type Tone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Menu, type MenuItem } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useResendInvite, useUpdateUser, useUsers, type TeamUser, type UserStatus, type WorkshopDevice } from './api';
import { InvitePanel } from './InvitePanel';
import { RolesMatrix } from './RolesMatrix';
import { WorkshopPanel } from './WorkshopPanel';
import styles from './UsersPage.module.css';

export const STATUS_BADGE: Record<UserStatus, { label: string; tone: Tone }> = {
  active: { label: 'Aktivní', tone: 'success' },
  invited: { label: 'Pozvánka odeslána', tone: 'warning' },
  blocked: { label: 'Zablokovaný', tone: 'danger' },
};

function initials(name: string, email: string): string {
  const fromName = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return fromName || (email[0] ?? '?').toUpperCase();
}

type Panel = { kind: 'invite' } | { kind: 'role'; user: TeamUser } | { kind: 'workshop' } | null;

/** U01–U05: users with invitations, roles, block/unblock, the workshop tablet; tab U03 roles matrix. */
export function UsersPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'role' ? 'role' : 'users';
  const users = useUsers();
  const update = useUpdateUser();
  const resend = useResendInvite();
  const toast = useToast();
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Uživatelé a role · Pekárna U Lípy';
  }, []);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.');

  const setBlocked = (u: TeamUser, blocked: boolean, undo = true) => {
    setError(null);
    update.mutate(
      { id: u.id, blocked },
      {
        onSuccess: () => {
          if (!undo) return;
          toast.show({
            message: blocked ? `${u.name || u.email} má zablokovaný přístup.` : `${u.name || u.email} má zase přístup.`,
            actionLabel: 'Vrátit',
            onAction: () => setBlocked(u, !blocked, false),
          });
        },
        onError: fail,
      },
    );
  };

  const menuFor = (u: TeamUser): MenuItem[] => {
    if (u.isSelf) return [];
    if (u.status === 'blocked') return [{ label: 'Odblokovat přístup', onSelect: () => setBlocked(u, false) }];
    const role: MenuItem = { label: 'Změnit roli', onSelect: () => setPanel({ kind: 'role', user: u }) };
    const block: MenuItem = { label: u.status === 'invited' ? 'Zrušit pozvánku' : 'Zablokovat přístup', danger: true, onSelect: () => setBlocked(u, true) };
    if (u.status === 'invited') {
      const again: MenuItem = {
        label: 'Poslat pozvánku znovu',
        onSelect: () => {
          setError(null);
          resend.mutate(u.id, { onSuccess: () => toast.show({ message: 'Pozvánka je znovu odeslaná.' }), onError: fail });
        },
      };
      return [again, role, block];
    }
    return [role, block];
  };

  const data = users.data;
  const onlyMe = data !== undefined && data.users.length === 1 && data.users[0]?.isSelf === true;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Uživatelé a role"
        lead="Kdo se do administrace přihlásí a co v ní smí dělat."
        actions={
          <Button icon="person_add" onClick={() => setPanel({ kind: 'invite' })}>
            Pozvat uživatele
          </Button>
        }
      />
      <Tabs
        label="Uživatelé a role"
        idPrefix="uzivatele"
        tabs={[
          { id: 'users', label: 'Uživatelé' },
          { id: 'role', label: 'Role a oprávnění' },
        ]}
        value={tab}
        onChange={(id) => setParams(id === 'role' ? { tab: 'role' } : {}, { replace: true })}
      />
      <div id="uzivatele-panel" role="tabpanel" aria-labelledby={`uzivatele-tab-${tab}`} className={styles.panel}>
        {tab === 'role' ? (
          <RolesMatrix />
        ) : (
          <>
            {error ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}
            {users.isError ? (
              <div className={styles.errorRow}>
                <Alert title="Uživatele se nepodařilo načíst">Zkontrolujte připojení a zkuste to znovu.</Alert>
                <Button variant="secondary" icon="refresh" onClick={() => void users.refetch()} loading={users.isFetching}>
                  Zkusit znovu
                </Button>
              </div>
            ) : null}
            {users.isPending ? (
              <UsersSkeleton />
            ) : data ? (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption className="visually-hidden">Uživatelé administrace</caption>
                  <thead>
                    <tr>
                      <th scope="col">Jméno</th>
                      <th scope="col" className={styles.emailCol}>
                        E-mail / přihlášení
                      </th>
                      <th scope="col" className={styles.roleCol}>
                        Role
                      </th>
                      <th scope="col" className={styles.loginCol}>
                        Naposledy přihlášen
                      </th>
                      <th scope="col" className={styles.stateCol}>
                        Stav
                      </th>
                      <th scope="col" className={styles.menuCol}>
                        <span className="visually-hidden">Akce</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.map((u) => {
                      const badge = STATUS_BADGE[u.status];
                      const items = menuFor(u);
                      return (
                        <tr key={u.id}>
                          <td>
                            <span className={styles.person}>
                              <span className={styles.avatar} aria-hidden="true">
                                {initials(u.name, u.email)}
                              </span>
                              <span className={styles.nameBox}>
                                <span className="t-body-strong">{u.name || u.email}</span>
                                {u.isSelf ? <span className="t-small t-muted">Vy</span> : null}
                                <span className={`t-small t-muted ${styles.mobileOnly}`}>{u.email}</span>
                                <span className={`t-small t-secondary ${styles.phoneOnly}`}>{u.role.name}</span>
                                <span className={styles.phoneOnly}>
                                  <Badge tone={badge.tone}>{badge.label}</Badge>
                                </span>
                              </span>
                            </span>
                          </td>
                          <td className={`${styles.emailCol} t-secondary`}>{u.email}</td>
                          <td className={styles.roleCol}>{u.role.name}</td>
                          <td className={`${styles.loginCol} t-secondary`}>{relativeMoment(u.lastLoginAt)}</td>
                          <td className={styles.stateCol}>
                            <Badge tone={badge.tone}>{badge.label}</Badge>
                            {u.status === 'invited' && u.invitation?.expired ? <span className={`t-small ${styles.warn}`}>Pozvánka vypršela</span> : null}
                          </td>
                          <td className={styles.menuCol}>{items.length ? <Menu label={`Akce pro ${u.name || u.email}`} items={items} /> : null}</td>
                        </tr>
                      );
                    })}
                    <WorkshopRow device={data.workshop} onPin={() => setPanel({ kind: 'workshop' })} />
                  </tbody>
                </table>
                {onlyMe ? (
                  <EmptyState
                    icon="group"
                    title="Zatím tu jste jen vy"
                    action={
                      <span className={styles.emptyActions}>
                        <Button icon="person_add" onClick={() => setPanel({ kind: 'invite' })}>
                          Pozvat uživatele
                        </Button>
                        <Button variant="secondary" icon="bakery_dining" onClick={() => setPanel({ kind: 'workshop' })}>
                          Nastavit tablet pro dílnu
                        </Button>
                      </span>
                    }
                  >
                    Pozvěte prodavače a pekaře. Každý dostane e-mail s odkazem a nastaví si heslo. Pro dílnu stačí sdílený tablet s PINem.
                  </EmptyState>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      {panel?.kind === 'invite' || panel?.kind === 'role' ? (
        <InvitePanel
          user={panel.kind === 'role' ? panel.user : null}
          onClose={() => setPanel(null)}
          onEditExisting={(id) => {
            const existing = data?.users.find((u) => u.id === id);
            setPanel(existing && !existing.isSelf ? { kind: 'role', user: existing } : null);
          }}
          onDone={(message) => {
            setPanel(null);
            toast.show({ message });
          }}
        />
      ) : null}
      {panel?.kind === 'workshop' ? (
        <WorkshopPanel
          onClose={() => setPanel(null)}
          onDone={(message) => {
            setPanel(null);
            toast.show({ message });
          }}
        />
      ) : null}
    </div>
  );
}

function WorkshopRow({ device, onPin }: { device: WorkshopDevice; onPin: () => void }) {
  const badge: { label: string; tone: Tone } = !device.pinSet ? { label: 'PIN nenastaven', tone: 'neutral' } : device.locked ? { label: 'Zamčeno', tone: 'danger' } : { label: 'Aktivní', tone: 'success' };
  return (
    <tr className={styles.deviceRow}>
      <td>
        <span className={styles.person}>
          <span className={styles.avatar} aria-hidden="true">
            TD
          </span>
          <span className={styles.nameBox}>
            <span className="t-body-strong">Tablet v dílně</span>
            <span className={`t-small t-muted ${styles.mobileOnly}`}>{device.pinSet ? 'PIN 4 číslice' : 'PIN zatím není nastavený'}</span>
            <span className={styles.phoneOnly}>
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </span>
          </span>
        </span>
      </td>
      <td className={`${styles.emailCol} t-secondary`}>{device.pinSet ? 'PIN 4 číslice' : 'PIN zatím není nastavený'}</td>
      <td className={styles.roleCol}>Dílna (sdílené zařízení)</td>
      <td className={`${styles.loginCol} t-secondary`} title={device.pinChangedBy ? `PIN změnil(a) ${device.pinChangedBy}` : undefined}>
        {device.pinChangedAt ? `PIN změněn ${relativeMoment(device.pinChangedAt)}` : '—'}
      </td>
      <td className={styles.stateCol}>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </td>
      <td className={styles.menuCol}>
        <Menu label="Akce pro tablet v dílně" items={[{ label: device.pinSet ? 'Změnit PIN a pekaře' : 'Nastavit PIN a pekaře', onSelect: onPin }]} />
      </td>
    </tr>
  );
}

function UsersSkeleton() {
  return (
    <div className={styles.tableWrap} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme uživatele…</span>
      <div className={styles.skeletonHead} aria-hidden="true" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={styles.skeletonRow} aria-hidden="true">
          <Skeleton width={32} height={32} />
          <Skeleton width={160} height={12} />
          <span className={styles.skeletonSpacer} />
          <Skeleton width={180} height={12} />
          <Skeleton width={120} height={12} />
          <Skeleton width={100} height={12} />
          <Skeleton width={70} height={20} />
        </div>
      ))}
    </div>
  );
}
