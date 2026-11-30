import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../ui/Icon';
import styles from './When.module.css';

export type TimeOption = { id: number; start: string; label: string; full: boolean };

type Props = {
  id: string;
  /** «Čas vyzvednutí» / «Čas doručení» */
  label: string;
  options: TimeOption[];
  value: number | null;
  onChange: (id: number) => void;
  error?: string;
  helper?: string;
  /** All times full (K-M09): the field is disabled and shows this text. */
  disabledText?: string;
};

/** «9:00 až 11:00, volno» */
const spoken = (o: TimeOption) => `${o.label.replace('–', ' až ')}, ${o.full ? 'plno' : 'volno'}`;

/**
 * «Čas vyzvednutí» (T-1225 K-M04–07, K-D04–06): select-only combobox (WAI-ARIA APG) in the Web
 * Input look. Full times stay in the list with «Plno» and can't be chosen; the active row skips them.
 * Keys: Enter/Space/↓/Alt+↓ open, ↑/↓ free rows, Home/End, Enter/Space pick, Esc, Tab picks, digits jump.
 */
export function TimeSelect({ id, label, options, value, onChange, error, helper, disabledText }: Props) {
  const listId = useId();
  const labelId = `${id}-label`;
  const noteId = `${id}-note`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef({ text: '', at: 0 });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const disabled = disabledText !== undefined;
  const picked = options.find((o) => o.id === value) ?? null;
  const note = disabled ? undefined : (error ?? helper);
  const free = options.map((o, i) => (o.full ? -1 : i)).filter((i) => i >= 0);

  const show = () => {
    const sel = options.findIndex((o) => o.id === value && !o.full);
    setActive(sel >= 0 ? sel : (free[0] ?? -1));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const pick = (index: number) => {
    const o = options[index];
    if (!o || o.full) return;
    onChange(o.id);
    close();
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  });
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  const step = (dir: 1 | -1) => {
    const pos = free.indexOf(active);
    if (pos < 0) return free[dir === 1 ? 0 : free.length - 1] ?? -1;
    return free[Math.min(free.length - 1, Math.max(0, pos + dir))] ?? active;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!e.altKey) setActive(step(1));
        return;
      case 'ArrowUp':
        e.preventDefault();
        setActive(step(-1));
        return;
      case 'Home':
        e.preventDefault();
        setActive(free[0] ?? -1);
        return;
      case 'End':
        e.preventDefault();
        setActive(free[free.length - 1] ?? -1);
        return;
      case 'Enter':
      case ' ':
        e.preventDefault();
        pick(active);
        return;
      case 'Escape':
        e.preventDefault();
        close();
        return;
      case 'Tab':
        if (active >= 0) onChange(options[active]!.id);
        setOpen(false);
        return;
      default:
        if (/^\d$/.test(e.key)) {
          // Typing «1» or «11» jumps to the free row starting at that hour.
          const now = Date.now();
          typed.current = { text: now - typed.current.at > 700 ? e.key : typed.current.text + e.key, at: now };
          const hit = free.find((i) => options[i]!.label.startsWith(typed.current.text)) ?? free.find((i) => options[i]!.label.startsWith(e.key));
          if (hit !== undefined) setActive(hit);
        }
    }
  };

  return (
    <div ref={root} className={styles.field}>
      <span id={labelId} className={`${styles.label} ${disabled ? styles.labelDisabled : ''}`}>
        {label}
      </span>
      <div className={styles.anchor}>
        <button
          ref={button}
          id={id}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-labelledby={labelId}
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={error && !disabled ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          disabled={disabled}
          className={`${styles.control} ${open ? styles.open : ''} ${error && !disabled ? styles.error : ''}`}
          onClick={() => (open ? close() : show())}
          onKeyDown={onKeyDown}
        >
          <span className={`${styles.value} ${picked && !disabled ? '' : styles.placeholder}`}>{disabled ? disabledText : picked ? picked.label : 'Vyberte čas'}</span>
          <Icon name="expand_more" size={24} className={styles.chevron} />
        </button>
        {open ? (
          <ul id={listId} role="listbox" aria-labelledby={labelId} className={styles.panel} tabIndex={-1}>
            {options.map((o, i) => (
              // Keys are handled on the combobox (aria-activedescendant), as the APG select-only pattern does.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.id === value}
                aria-disabled={o.full || undefined}
                aria-label={spoken(o)}
                className={`${styles.option} ${i === active ? styles.active : ''} ${o.full ? styles.full : ''}`}
                onPointerMove={() => !o.full && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                <span>{o.label}</span>
                {o.id === value && !o.full ? <Icon name="check" size={24} className={styles.check} /> : <span className={styles.optionNote}>{o.full ? 'Plno' : 'Volno'}</span>}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {note ? (
        <p id={noteId} className={error ? styles.noteError : styles.note}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** K-M08 / K-D07: label + 48 px skeleton (shown after 300 ms, CSS). */
export function FieldSkeleton({ label }: { label: string }) {
  return (
    <div className={styles.field}>
      <span className={styles.label}>{label}</span>
      <span className={styles.skeleton} />
    </div>
  );
}
