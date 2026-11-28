import styles from './DayTab.module.css';

type Props = { weekday: string; date: string; selected: boolean; soldOut?: boolean; onClick: () => void; id?: string; tabIndex?: number; onKeyDown?: (e: React.KeyboardEvent) => void };

/** Web · Day tab 15:267: «SO» + «28. 11.»; Selected = ink fill; SoldOut = muted but still selectable (shows W-M05). */
export function DayTab({ weekday, date, selected, soldOut = false, onClick, id, tabIndex, onKeyDown }: Props) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      className={[styles.tab, selected ? styles.on : '', soldOut ? styles.soldOut : ''].join(' ')}
      onClick={onClick}
    >
      <span className={styles.weekday}>{weekday}</span>
      <span className={styles.date}>{date}</span>
      {soldOut ? <span className="visually-hidden">, vyprodáno</span> : null}
    </button>
  );
}
