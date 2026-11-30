import { Icon } from '@admin/ui/Icon';
import type { ItemStage } from '../api/types';
import type { BadgeTone } from '../model';
import styles from './kit.module.css';

/** Dílna/Stav položky 222:160: 32 px, not interactive, the meta line next to it says the state in words. */
export function StageIndicator({ stage }: { stage: ItemStage }) {
  return (
    <span className={[styles.stage, styles[stage]].join(' ')} aria-hidden="true" data-stage={stage}>
      {stage === 'baked' ? <Icon name="bakery_dining" size={20} /> : stage === 'packed' ? <Icon name="check" size={20} /> : null}
    </span>
  );
}

/** Preloaf Badge 167:141 tones used by the Dílna. */
export function StatusBadge({ tone, children }: { tone: BadgeTone; children: string }) {
  return <span className={[styles.badge, styles[`badge_${tone}`]].join(' ')}>{children}</span>;
}

/** 4 px (list) or 8 px (detail) bar; brand while open, success when complete. */
export function ProgressBar({ done, total, thick = false, label }: { done: number; total: number; thick?: boolean; label?: string }) {
  const percent = total === 0 ? 0 : Math.round((100 * done) / total);
  const complete = total > 0 && done === total;
  return (
    <span
      className={[styles.track, thick ? styles.thick : ''].join(' ')}
      role={label ? 'progressbar' : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? total : undefined}
      aria-valuenow={label ? done : undefined}
      aria-hidden={label ? undefined : true}
    >
      <span className={[styles.fill, complete ? styles.fillDone : ''].join(' ')} style={{ width: `${percent}%` }} />
    </span>
  );
}

/** Skeleton rect bg/subtle r 8 (circle r 16, bar r 4). */
export function Skel({ width = '100%', height = 16, shape = 'rect' }: { width?: number | string; height?: number; shape?: 'rect' | 'circle' | 'bar' }) {
  return <span className={[styles.skel, styles[`skel_${shape}`]].join(' ')} style={{ width, height }} aria-hidden="true" />;
}
