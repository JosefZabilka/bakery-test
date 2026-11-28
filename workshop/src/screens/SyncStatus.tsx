import { Icon } from '@admin/ui/Icon';
import type { SyncView } from '../model';
import styles from './SyncStatus.module.css';

/** Sync status of the top bar (T04 §7); a tap sends the waiting changes and reloads now. */
export function SyncStatus({ view, small = false, onRetry }: { view: SyncView; small?: boolean; onRetry: () => void }) {
  return (
    <button type="button" className={[styles.status, styles[view.tone], small ? styles.small : ''].join(' ')} onClick={onRetry} aria-live="polite" title="Odeslat a načíst znovu">
      <Icon name={view.icon} size={small ? 16 : 20} spin={view.icon === 'progress_activity'} />
      <span>{view.text}</span>
    </button>
  );
}
