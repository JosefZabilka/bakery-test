import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './Alert.module.css';

type Tone = 'danger' | 'warning' | 'info' | 'success';
const ICON: Record<Tone, IconName> = { danger: 'error', warning: 'warning', info: 'info', success: 'check' };

/** Error alert of U08 (danger bg + border, icon, title + message); other tones for later screens. */
export function Alert({ tone = 'danger', title, children }: { tone?: Tone; title: string; children?: ReactNode }) {
  return (
    <div className={`${styles.alert} ${styles[tone]}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={ICON[tone]} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {children ? <div className={styles.message}>{children}</div> : null}
      </div>
    </div>
  );
}
