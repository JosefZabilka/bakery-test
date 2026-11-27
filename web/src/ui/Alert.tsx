import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './Alert.module.css';

type AlertType = 'info' | 'warning' | 'error' | 'success';
const ICON: Record<AlertType, IconName> = { info: 'info', warning: 'warning', error: 'error', success: 'check' };

/** Web · Alert 15:247. Errors are announced (role="alert"), the rest is a polite status. */
export function Alert({ type = 'info', title, children }: { type?: AlertType; title: string; children?: ReactNode }) {
  return (
    <div className={`${styles.alert} ${styles[type]}`} role={type === 'error' ? 'alert' : 'status'}>
      <Icon name={ICON[type]} size={22} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {children ? <div className={styles.message}>{children}</div> : null}
      </div>
    </div>
  );
}
