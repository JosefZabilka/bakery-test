import { NavLink } from 'react-router';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './NavItem.module.css';

type Props = { to: string; icon: IconName; label: string; count?: number; countLabel?: string; end?: boolean };

/** Admin · Nav item 3:122 – 208×36, active = accent subtle + aria-current="page". */
export function NavItem({ to, icon, label, count, countLabel, end = false }: Props) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ''}`}>
      <Icon name={icon} />
      <span className={styles.label}>{label}</span>
      {count !== undefined ? (
        <span className={styles.count}>
          {count}
          {countLabel ? <span className="visually-hidden"> {countLabel}</span> : null}
        </span>
      ) : null}
    </NavLink>
  );
}
