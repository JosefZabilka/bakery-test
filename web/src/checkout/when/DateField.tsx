import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Settings } from '../../api/types';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { Icon } from '../../ui/Icon';
import {
  addMonths,
  cell,
  cellLabel,
  dayValue,
  daySpoken,
  firstSelectable,
  monthGrid,
  monthHasSelectable,
  monthLabel,
  monthOf,
  monthRange,
  moveKey,
  rulesLine,
  selectable,
  statusLine,
  WEEK_HEAD,
  type Calendar,
} from './calendar';
import styles from './When.module.css';

/** Below 768 px the calendar opens as a bottom sheet (K-M02), above as a popover (K-D02). */
const SHEET = '(max-width: 767px)';

type RulesSettings = Pick<Settings, 'ordering' | 'openingHours' | 'delivery'>;

type Props = {
  id: string;
  /** «Den vyzvednutí» / «Den doručení» */
  label: string;
  cal: Calendar;
  value: string | null;
  onChange: (date: string) => void;
  settings: RulesSettings | undefined;
  /** No bookable day at all: the field shows this text, disabled. */
  disabledText?: string;
};

/**
 * «Den vyzvednutí» (T-1225 K-M01–03, K-D01–03): an Input-looking button with the day; the calendar
 * opens in a popover (desktop) or a bottom sheet (phone). WAI-ARIA APG «Date picker dialog».
 */
export function DateField({ id, label, cal, value, onChange, settings, disabledText }: Props) {
  const labelId = `${id}-label`;
  const [open, setOpen] = useState(false);
  const sheet = useMediaQuery(SHEET);
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const disabled = disabledText !== undefined;

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const pick = (date: string) => {
    setOpen(false);
    button.current?.focus();
    if (date !== value) onChange(date);
  };

  // Popover: a click outside closes it (no refocus: the click went elsewhere).
  useEffect(() => {
    if (!open || sheet) return;
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, sheet]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' && e.altKey) {
      e.preventDefault();
      setOpen(true);
    }
  };

  const valueText = disabled ? disabledText : value ? dayValue(value) : 'Vyberte den';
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
          className={`${styles.control} ${open ? styles.open : ''}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={value && !disabled ? `${label}, ${daySpoken(value)}` : `${label}, ${valueText}`}
          disabled={disabled}
          onClick={() => (open ? close() : setOpen(true))}
          onKeyDown={onKeyDown}
        >
          <span className={`${styles.value} ${value && !disabled ? '' : styles.placeholder}`}>{valueText}</span>
          <Icon name="calendar_today" size={24} className={styles.calendarIcon} />
        </button>
        {open && !sheet ? (
          // Esc anywhere in the dialog closes it (APG date picker dialog); the controls inside are buttons.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
          <div
            className={styles.popover}
            role="dialog"
            aria-modal="true"
            aria-label={`Vyberte ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
            onBlur={(e) => {
              // Tab out of the dialog closes it.
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && e.relatedTarget !== button.current) setOpen(false);
            }}
          >
            <CalendarPanel cal={cal} value={value} onPick={pick} settings={settings} large={false} />
          </div>
        ) : null}
      </div>
      {open && sheet ? <Sheet title={label} onClose={() => close()} cal={cal} value={value} onPick={pick} settings={settings} /> : null}
    </div>
  );
}

/** K-M02: bottom sheet on the native <dialog> (focus trap, inert page); tap a day = pick and close. */
function Sheet({ title, onClose, cal, value, onPick, settings }: { title: string; onClose: () => void; cal: Calendar; value: string | null; onPick: (d: string) => void; settings: RulesSettings | undefined }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const drag = useRef<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.showModal === 'function' && !el.open) el.showModal();
    else el.setAttribute('open', '');
    // showModal() focuses the first button («Předchozí měsíc»): the APG wants the selected day.
    el.querySelector<HTMLButtonElement>('[role=grid] button[tabindex="0"]')?.focus();
    // Lock the page under the sheet.
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = before;
    };
  }, []);
  const onDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Not from the «Zavřít» button: its own click closes.
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onDragEnd = (e: ReactPointerEvent) => {
    // Swipe down on the handle or the header closes without a change.
    if (drag.current !== null && e.clientY - drag.current > 60) onClose();
    drag.current = null;
  };
  return (
    // The click handler only catches taps on the scrim; keyboard users close with Esc or «Zavřít».
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.sheetInner}>
        <div className={styles.sheetTop} onPointerDown={onDragStart} onPointerUp={onDragEnd}>
          <span className={styles.handle} aria-hidden="true" />
          <div className={styles.sheetHead}>
            <h2 id={titleId} className={styles.sheetTitle}>
              {title}
            </h2>
            <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Zavřít">
              <Icon name="close" size={24} />
            </button>
          </div>
        </div>
        <CalendarPanel cal={cal} value={value} onPick={onPick} settings={settings} large />
      </div>
    </dialog>
  );
}

type PanelProps = { cal: Calendar; value: string | null; onPick: (date: string) => void; settings: RulesSettings | undefined; large: boolean };

/** Month row, weekday heads, the grid (roving tabindex) and the footer with the focused day's status. */
function CalendarPanel({ cal, value, onPick, settings, large }: PanelProps) {
  const start = value ?? firstSelectable(cal) ?? cal.last;
  const [month, setMonth] = useState(monthOf(start));
  const [focused, setFocused] = useState(start);
  const monthId = useId();
  const grid = useRef<HTMLTableElement>(null);
  // Focus goes to the selected day on open and follows the arrow keys (not the month buttons).
  const moveFocus = useRef(true);
  const { min, max } = monthRange(cal);
  const hours = settings?.openingHours ?? [];

  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused, month]);

  const go = (date: string) => {
    setFocused(date);
    setMonth(monthOf(date));
  };
  const flip = (delta: number) => {
    const next = addMonths(month, delta);
    setMonth(next);
    // Keep the roving tab stop inside the shown month.
    const inMonth = [...cal.days.keys()].find((d) => monthOf(d) === next && selectable(cal, d)) ?? `${next}-01`;
    setFocused(value && monthOf(value) === next ? value : inMonth);
  };
  const onGridKey = (e: KeyboardEvent<HTMLTableElement>) => {
    const next = moveKey(cal, focused, e.key);
    if (next) {
      e.preventDefault();
      moveFocus.current = true;
      go(next);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (selectable(cal, focused)) onPick(focused);
    }
  };

  const prevOk = month > min && monthHasSelectable(cal, addMonths(month, -1));
  const nextOk = month < max && monthHasSelectable(cal, addMonths(month, 1));
  // Footer: the focused day when it's in view, else the selected one («Vybráno: …»).
  const shown = monthOf(focused) === month ? focused : null;
  const status = shown ? statusLine(cal, shown, hours) : value ? `Vybráno: ${dayValue(value).charAt(0).toLowerCase()}${dayValue(value).slice(1)}` : null;
  const rules = rulesLine(cal, shown ?? value ?? focused, settings);

  return (
    <div className={`${styles.calendar} ${large ? styles.large : ''}`}>
      <div className={styles.monthRow}>
        <p id={monthId} className={styles.month} aria-live="polite">
          {monthLabel(month)}
        </p>
        <button type="button" className={styles.iconButton} aria-label="Předchozí měsíc" aria-disabled={!prevOk || undefined} onClick={() => prevOk && flip(-1)}>
          <Icon name="chevron_right" size={24} className={styles.flipped} />
        </button>
        <button type="button" className={styles.iconButton} aria-label="Další měsíc" aria-disabled={!nextOk || undefined} onClick={() => nextOk && flip(1)}>
          <Icon name="chevron_right" size={24} />
        </button>
      </div>
      <table ref={grid} role="grid" aria-labelledby={monthId} className={styles.grid} onKeyDown={onGridKey}>
        <thead>
          <tr>
            {WEEK_HEAD.map((w) => (
              <th key={w.short} scope="col" abbr={w.long}>
                {w.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(month).map((week, i) => (
            <tr key={i}>
              {week.map((date, j) => {
                if (!date) return <td key={j} />;
                const c = cell(cal, date);
                const can = c.status === 'free';
                const today = date === cal.today;
                const cls = [
                  styles.day,
                  can ? styles.free : styles.unavailable,
                  c.status === 'soldOut' || c.status === 'full' ? styles.soldOut : '',
                  today ? styles.today : '',
                  date === value ? styles.selected : '',
                ].join(' ');
                return (
                  <td key={date} aria-selected={date === value}>
                    <button
                      type="button"
                      data-date={date}
                      className={cls}
                      tabIndex={date === focused ? 0 : -1}
                      aria-label={cellLabel(cal, date, hours)}
                      aria-disabled={!can || undefined}
                      aria-current={today ? 'date' : undefined}
                      onClick={() => {
                        setFocused(date);
                        if (can) onPick(date);
                      }}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.footer}>
        {/* Read out as the focus moves (APG): the day and why it can or can't be picked. */}
        <p className={styles.status} aria-live="polite">
          {status}
        </p>
        {rules ? <p className={styles.rules}>{rules}</p> : null}
      </div>
    </div>
  );
}
