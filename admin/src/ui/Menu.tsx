import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './Menu.module.css';

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; icon?: IconName; checked?: boolean };

type Props = {
  /** Accessible name of the trigger, e.g. «Akce pro Lenka Horáková». */
  label: string;
  items: MenuItem[];
  /** Visible trigger content; default = icon-only `more_vert`. */
  trigger?: ReactNode;
  triggerClassName?: string;
  align?: 'left' | 'right';
  width?: number;
};

/**
 * Dropdown menu (K02 pattern: panel p4 g2, items 36 px, r8, shadow). Menu-button semantics: the
 * trigger opens with Enter/Space/ArrowDown, arrows move, Esc closes and returns focus.
 */
export function Menu({ label, items, trigger, triggerClassName, align = 'right', width = 290 }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return undefined;
    itemRefs.current[Math.max(0, items.findIndex((i) => i.checked))]?.focus();
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, items]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKey = (e: KeyboardEvent, index: number) => {
    const delta = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close();
    } else if (delta) {
      e.preventDefault();
      itemRefs.current[(index + delta + items.length) % items.length]?.focus();
    }
  };

  return (
    <div className={styles.root} ref={root}>
      <button
        ref={button}
        type="button"
        className={triggerClassName ?? styles.iconTrigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={trigger ? undefined : label}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger ?? <Icon name="more_vert" />}
      </button>
      {open ? (
        <div id={id} role="menu" aria-label={label} className={`${styles.panel} ${align === 'left' ? styles.left : styles.right}`} style={{ width }}>
          {items.map((item, i) => (
            <button
              key={item.label}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              tabIndex={-1}
              className={`${styles.item} ${item.danger ? styles.danger : ''} ${item.checked ? styles.checked : ''}`}
              onKeyDown={(e) => onKey(e, i)}
              onClick={() => {
                setOpen(false);
                button.current?.focus();
                item.onSelect();
              }}
            >
              {item.icon ? <Icon name={item.icon} /> : null}
              <span className={styles.itemLabel}>{item.label}</span>
              {item.checked ? <Icon name="check" className={styles.tick} /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
