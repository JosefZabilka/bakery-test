import { useRef } from 'react';
import type { Day } from '../api/types';
import { dayShort } from '../lib/czechDays';
import { DayTab } from '../ui/DayTab';
import styles from './DayTabs.module.css';

const NBSP = '\u00a0';

/** Row of day tabs (tablist with arrow-key navigation, roving tabindex). */
export function DayTabs({ days, selected, onSelect, label }: { days: Day[]; selected: string | null; onSelect: (date: string) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (index: number) => {
    const target = days[(index + days.length) % days.length];
    if (!target) return;
    onSelect(target.date);
    ref.current?.querySelector<HTMLButtonElement>(`#day-${target.date}`)?.focus();
  };
  return (
    <div ref={ref} className={styles.tabs} role="tablist" aria-label={label}>
      {days.map((d, i) => {
        const [, m, dd] = d.date.split('-').map(Number);
        return (
          <DayTab
            key={d.date}
            id={`day-${d.date}`}
            weekday={dayShort(d.date)}
            date={`${dd}.${NBSP}${m}.`}
            selected={d.date === selected}
            soldOut={d.soldOut}
            tabIndex={d.date === selected || (selected === null && i === 0) ? 0 : -1}
            onClick={() => onSelect(d.date)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                move(i + 1);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                move(i - 1);
              } else if (e.key === 'Home') {
                e.preventDefault();
                move(0);
              } else if (e.key === 'End') {
                e.preventDefault();
                move(days.length - 1);
              }
            }}
          />
        );
      })}
    </div>
  );
}
