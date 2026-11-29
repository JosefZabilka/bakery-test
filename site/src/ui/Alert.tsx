import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './Alert.module.css';

const ICONS: Record<string, IconName> = { info: 'info', success: 'check_circle', warning: 'warning', error: 'error' };

/** DS Alert (167:167): 4 px left border, icon 20, title Body strong + text Small. Errors are announced (role=alert). */
export function Alert({ tone = 'info', title, children, id, tabIndex }: { tone?: 'info' | 'success' | 'warning' | 'error'; title?: ReactNode; children?: ReactNode; id?: string; tabIndex?: number }) {
  return (
    <div className={`${styles.alert} ${styles[tone]}`} role={tone === 'error' ? 'alert' : undefined} id={id} tabIndex={tabIndex}>
      <Icon name={ICONS[tone] ?? 'info'} size={20} className={styles.icon} />
      <div className={styles.content}>
        {title ? <p className="t-body-strong">{title}</p> : null}
        {children ? <p className={`t-small ${styles.text}`}>{children}</p> : null}
      </div>
    </div>
  );
}
