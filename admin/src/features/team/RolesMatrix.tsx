import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { SkeletonRows } from '../../ui/Skeleton';
import { useRoles } from './api';
import styles from './RolesMatrix.module.css';

/** U03: read-only matrix of the server's role → permission map (roles are fixed in code, Majitel locked). */
export function RolesMatrix() {
  const roles = useRoles();
  if (roles.isPending) return <SkeletonRows rows={8} label="Načítáme role…" />;
  if (roles.isError) {
    return (
      <div className={styles.errorRow}>
        <Alert title="Role se nepodařilo načíst">Zkontrolujte připojení a zkuste to znovu.</Alert>
        <Button variant="secondary" icon="refresh" onClick={() => void roles.refetch()} loading={roles.isFetching}>
          Zkusit znovu
        </Button>
      </div>
    );
  }
  const { roles: list, permissions } = roles.data;
  return (
    <div className={styles.card}>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <caption className="visually-hidden">Role a oprávnění</caption>
          <thead>
            <tr>
              <th scope="col">Oprávnění</th>
              {list.map((r) => (
                <th key={r.slug} scope="col" className={styles.roleCol}>
                  {r.name}
                  <span className="t-small t-muted">{r.members === 1 ? '1 člověk' : r.members >= 2 && r.members <= 4 ? `${r.members} lidé` : `${r.members} lidí`}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {permissions.map((p) => (
              <tr key={p.key}>
                <th scope="row">{p.label}</th>
                {list.map((r) => {
                  const on = r.permissions.includes(p.key);
                  return (
                    <td key={r.slug} className={styles.roleCol}>
                      {on ? <Icon name="check" className={styles.on} /> : <span className={styles.off} aria-hidden="true">–</span>}
                      <span className="visually-hidden">{on ? 'ano' : 'ne'}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.note}>
        <Icon name="info" size={16} />
        <span>Majitel má vždy všechna oprávnění. Dílna je sdílený tablet bez osobního účtu: přihlašuje se PINem a vidí jen režim pro dílnu. Role jsou pevně dané; roli člověka změníte v záložce Uživatelé.</span>
      </p>
    </div>
  );
}
