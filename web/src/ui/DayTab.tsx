import styles from './DayTab.module.css';

type Props = { weekday: string; date: string; selected: boolean; disabled?: boolean; note?: string; onClick: () => void };

/** Web · Day tab: "so" + "28. 11.", selected = ink fill. Use inside a role="tablist". */
export function DayTab({ weekday, date, selected, disabled = false, note, onClick }: Props) {
  return (
    <button type="button" role="tab" aria-selected={selected} disabled={disabled} className={`${styles.tab} ${selected ? styles.on : ''}`} onClick={onClick}>
      <span className={styles.weekday}>{weekday}</span>
      <span className={styles.date}>{date}</span>
      {note ? <span className={styles.note}>{note}</span> : null}
    </button>
  );
}
