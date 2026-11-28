import { Icon } from '@admin/ui/Icon';
import type { IconName } from '@admin/ui/icons';
import type { ReactNode } from 'react';
import styles from './Notice.module.css';

type Tone = 'danger' | 'warning' | 'info' | 'success';
const ICON: Record<Tone, IconName> = { danger: 'error', warning: 'warning', info: 'info', success: 'check' };

/**
 * Workshop alerts. `large` = tablet detail alert (T05/T06/T07: r12, no border, icon 24, title Tablet body);
 * otherwise the PIN alert (T03/T16: r8, icon 20, title Body strong). `bordered` = the phone variant (TM03, TM08–TM10).
 */
export function Notice({ tone, title, icon, large = false, bordered = false, actions, children }: { tone: Tone; title: string; icon?: IconName; large?: boolean; bordered?: boolean; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className={[styles.notice, styles[tone], large ? styles.large : '', bordered ? styles.bordered : ''].join(' ')} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={icon ?? ICON[tone]} size={large ? 24 : 20} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {children ? <div className={styles.message}>{children}</div> : null}
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
    </div>
  );
}
