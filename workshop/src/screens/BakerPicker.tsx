import { Button } from '@admin/ui/Button';
import { useEffect, useId, useRef } from 'react';
import type { Baker } from '../api/types';
import styles from './BakerPicker.module.css';

/** TM14 «Kdo teď peče?»: bottom sheet on the phone, popover under «Peče: …» on the tablet (04 §4). */
export function BakerPicker({ variant, bakers, selectedId, onChoose, onClose }: { variant: 'sheet' | 'popover'; bakers: Baker[]; selectedId: number | null; onChoose: (b: Baker) => void; onClose: () => void }) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLInputElement>('input:checked') ?? panel.current?.querySelector<HTMLInputElement>('input');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  return (
    <div className={styles.layer}>
      <div className={variant === 'sheet' ? styles.scrim : styles.clear} onClick={onClose} role="presentation" />
      <div ref={panel} className={variant === 'sheet' ? styles.sheet : styles.popover} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        {variant === 'sheet' ? <span className={styles.grabber} aria-hidden="true" /> : null}
        <div className={styles.header}>
          <h2 id={titleId} className="t-tablet-title">
            Kdo teď peče?
          </h2>
          {variant === 'sheet' ? (
            <Button variant="text" size="lg" icon="close" onClick={onClose}>
              Zavřít
            </Button>
          ) : null}
        </div>
        <p className="t-body t-secondary">Odškrtnuté položky se uloží pod tímto jménem.</p>
        <div className={styles.list} role="radiogroup" aria-labelledby={titleId}>
          {bakers.map((b) => (
            <label key={b.id} className={[styles.row, b.id === selectedId ? styles.selected : ''].join(' ')}>
              <input
                type="radio"
                name="baker"
                className={styles.radio}
                checked={b.id === selectedId}
                onChange={() => onChoose(b)}
                onClick={() => {
                  if (b.id === selectedId) onChoose(b);
                }}
              />
              <span className={styles.who}>
                <span className="t-tablet-body">{b.name}</span>
                {b.source === 'user' ? <span className="t-small t-muted">Pekař</span> : null}
              </span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
