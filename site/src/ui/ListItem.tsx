import type { ReactNode } from 'react';
import { nb } from '../text';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './ListItem.module.css';

/**
 * DS List item (169:290): Yes = check_circle success, No = close muted, Requirement = own icon in brand.
 * `title` = the bold lead sentence (Body strong), then the text (Body).
 */
export function ListItem({ type = 'yes', icon, title, children }: { type?: 'yes' | 'no' | 'requirement'; icon?: IconName; title?: string; children?: ReactNode }) {
  const name: IconName = type === 'yes' ? 'check_circle' : type === 'no' ? 'close' : (icon ?? 'check');
  return (
    <li className={`${styles.item} ${styles[type]}`}>
      <Icon name={name} className={styles.icon} />
      <span className="t-body">
        {title ? <strong className={styles.title}>{nb(title)}</strong> : null}
        {title && children ? ' ' : null}
        {typeof children === 'string' ? nb(children) : children}
      </span>
    </li>
  );
}

export function List({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={[styles.list, className ?? ''].join(' ').trim()}>{children}</ul>;
}
