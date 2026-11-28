import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, isoWeekday, pragueToday } from '../../lib/format';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import type { Preset } from './range';
import { daysBetween, quickRanges, rangeLabel, rangeProblem } from './range';
import styles from './DateRangePicker.module.css';

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const DAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];

type Props = { from: string; to: string; onApply: (from: string, to: string, preset: Preset) => void; className?: string };

/** S02: input-as-select that opens quick ranges + a month calendar (click start, click end, «Použít»). */
export function DateRangePicker({ from, to, onApply, className }: Props) {
  const today = pragueToday();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState<string | null>(to);
  const [month, setMonth] = useState(to.slice(0, 7));
  const [focusDay, setFocusDay] = useState(to);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  useEffect(() => {
    if (open) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)?.focus();
  }, [open, focusDay]);

  const show = () => {
    setStart(from);
    setEnd(to);
    setMonth(to.slice(0, 7));
    setFocusDay(to);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const pick = (day: string) => {
    if (day > today) return;
    if (end !== null || day < start) {
      setStart(day);
      setEnd(null);
    } else setEnd(day);
    setFocusDay(day);
  };
  const onGridKey = (e: KeyboardEvent) => {
    const delta = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    if (!delta) return;
    e.preventDefault();
    const next = addDays(focusDay, delta);
    if (next > today) return;
    setFocusDay(next);
    setMonth(next.slice(0, 7));
  };

  const finalEnd = end ?? start;
  const problem = rangeProblem(start, finalEnd);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = `${month}-01`;
  const lead = isoWeekday(first) - 1;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  return (
    <div className={`${styles.root} ${className ?? ''}`} ref={root}>
      <button ref={trigger} type="button" className={styles.trigger} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : show())}>
        <Icon name="calendar_today" size={16} />
        <span>{rangeLabel(from, to)}</span>
        <Icon name="keyboard_arrow_down" />
      </button>
      {open ? (
        <div className={styles.popover} role="dialog" aria-label="Výběr období">
          <div className={styles.body}>
            <ul className={styles.presets}>
              {quickRanges(today).map((q) => {
                const selected = q.from === start && q.to === finalEnd;
                return (
                  <li key={q.id}>
                    <button
                      type="button"
                      className={`${styles.preset} ${selected ? styles.presetOn : ''}`}
                      aria-pressed={selected}
                      onClick={() => {
                        onApply(q.from, q.to, q.preset);
                        close();
                      }}
                    >
                      {q.label}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className={styles.calendar}>
              <div className={styles.monthRow}>
                <button type="button" className={styles.navBtn} onClick={() => shift(-1)} aria-label="Předchozí měsíc">
                  <Icon name="chevron_left" />
                </button>
                <span className="t-body-strong" aria-live="polite">
                  {MONTHS[m - 1]} {y}
                </span>
                <button type="button" className={styles.navBtn} onClick={() => shift(1)} aria-label="Další měsíc" disabled={month >= today.slice(0, 7)}>
                  <Icon name="chevron_right" />
                </button>
              </div>
              <div className={styles.weekdays} aria-hidden="true">
                {DAYS.map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </div>
              <div className={styles.days} ref={grid} role="group" aria-label={`${MONTHS[m - 1]} ${y}`}>
                {cells.map((d, i) =>
                  d === null ? (
                    <span key={`e${i}`} />
                  ) : (
                    <button
                      key={d}
                      type="button"
                      data-day={d}
                      tabIndex={d === focusDay ? 0 : -1}
                      disabled={d > today}
                      aria-pressed={d === start || d === finalEnd}
                      aria-label={`${Number(d.slice(8))}. ${m}. ${y}`}
                      className={[styles.day, d === start || d === finalEnd ? styles.edge : d > start && d < finalEnd ? styles.inside : ''].join(' ')}
                      onClick={() => pick(d)}
                      onKeyDown={onGridKey}
                    >
                      {Number(d.slice(8))}
                    </button>
                  ),
                )}
              </div>
            </div>
          </div>
          <div className={styles.footer}>
            <span className={`t-small ${problem ? styles.error : 't-secondary'}`}>
              {problem && end !== null ? problem : end === null ? 'Vyberte konec období' : `${rangeLabel(start, finalEnd)} · ${daysBetween(start, finalEnd)} dní`}
            </span>
            <Button variant="text" onClick={close}>
              Zrušit
            </Button>
            <Button
              disabled={problem !== null}
              onClick={() => {
                onApply(start, finalEnd, 'custom');
                close();
              }}
            >
              Použít
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
