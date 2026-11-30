import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { DeliveryArea } from '../api/types';
import { formatPostcode, typeAhead } from '../delivery/model';
import { Icon } from '../ui/Icon';
import styles from './AreaSelect.module.css';

type Props = {
  id: string;
  areas: DeliveryArea[];
  value: number | null;
  onChange: (id: number) => void;
  onClose?: () => void;
  error?: string;
  helper?: string;
};

const PC = (p: string) => formatPostcode(p).replace(' ', '\u00a0');

/**
 * «Oblast doručení» (T-1176): select-only combobox (WAI-ARIA APG) that looks like the Web Input:
 * a button with the picked «Obec · PSČ», a listbox below (Obec left, PSČ right). Keys: ↑/↓, Home/End,
 * Enter/Space pick, Esc closes, letters jump to the next town (type-ahead).
 */
export function AreaSelect({ id, areas, value, onChange, onClose, error, helper }: Props) {
  const listId = useId();
  const labelId = `${id}-label`;
  const noteId = `${id}-note`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picked = areas.find((a) => a.id === value) ?? null;
  const note = error ?? helper;

  const show = (index?: number) => {
    setActive(index ?? Math.max(0, areas.findIndex((a) => a.id === value)));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
    onClose?.();
  };
  const pick = (index: number) => {
    const a = areas[index];
    if (a) onChange(a.id);
    close();
  };

  // Click outside closes (no refocus: the click went elsewhere).
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  });
  // Keep the active option in view.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = areas.length - 1;
    if (last < 0) return;
    const move = (i: number) => {
      e.preventDefault();
      if (!open) show(i);
      else setActive(i);
    };
    switch (e.key) {
      case 'ArrowDown':
        return open ? move(Math.min(last, active + 1)) : move(Math.max(0, areas.findIndex((a) => a.id === value)));
      case 'ArrowUp':
        return open ? move(Math.max(0, active - 1)) : move(Math.max(0, areas.findIndex((a) => a.id === value)));
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (open) pick(active);
        else show();
        return;
      case 'Escape':
        if (open) {
          e.preventDefault();
          close();
        }
        return;
      case 'Tab':
        if (open) {
          pick(active);
        }
        return;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now();
          typed.current = { text: now - typed.current.at > 700 ? e.key : typed.current.text + e.key, at: now };
          const start = typed.current.text.length > 1 ? active - 1 : open ? active : Math.max(-1, areas.findIndex((a) => a.id === value));
          move(typeAhead(areas, typed.current.text, start < 0 ? last : start));
        }
    }
  };

  return (
    <div ref={root} className={styles.field}>
      <span id={labelId} className={styles.label}>
        Oblast doručení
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
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={`${styles.control} ${open ? styles.open : ''} ${error ? styles.error : ''}`}
          onClick={() => (open ? close() : show())}
          onKeyDown={onKeyDown}
        >
          <span className={`${styles.value} ${picked ? '' : styles.placeholder}`}>{picked ? `${picked.city} · ${PC(picked.postcode)}` : 'Vyberte obec'}</span>
          <Icon name="expand_more" size={24} className={styles.chevron} />
        </button>
        {open ? (
          <ul id={listId} role="listbox" aria-labelledby={labelId} className={styles.panel} tabIndex={-1}>
            {areas.map((a, i) => (
              // Keys are handled on the combobox (aria-activedescendant), as the APG select-only pattern does.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={a.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={a.id === value}
                className={`${styles.option} ${i === active ? styles.active : ''}`}
                onPointerMove={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                <span>{a.city}</span>
                <span className={styles.postcode}>{PC(a.postcode)}</span>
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
