import { Icon } from '@admin/ui/Icon';
import type { IconName } from '@admin/ui/icons';
import type { ReactNode } from 'react';
import styles from './Notice.module.css';

type Tone = 'danger' | 'warning' | 'info' | 'success';
const ICON: Record<Tone, IconName> = { danger: 'error', warning: 'warning', info: 'info', success: 'check' };

/**
 * Workshop alerts. With `phone` set it is the Preloaf Alert 167:167 of the order screens (T-1133: full width,
 * icon 24, title Body strong, its action below with gap 12, full width on the phone).
 * Without it, the PIN screen alert (T03/T16: r8, icon 20); `bordered` = its phone variant (TM03).
 */
export function Notice({ tone, title, icon, phone, bordered = false, actions, children }: { tone: Tone; title: string; icon?: IconName; phone?: boolean; bordered?: boolean; actions?: ReactNode; children?: ReactNode }) {
  const alert = phone !== undefined;
  return (
    <div className={[styles.notice, styles[tone], alert ? styles.alert : '', phone ? styles.phone : '', bordered ? styles.bordered : ''].join(' ')} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={icon ?? ICON[tone]} size={alert ? 24 : 20} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {children ? <div className={styles.message}>{children}</div> : null}
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
    </div>
  );
}
