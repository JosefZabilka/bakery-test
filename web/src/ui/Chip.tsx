import { Icon } from './Icon';
import styles from './Chip.module.css';

type Props = { selected: boolean; onClick: () => void; children: string };

/** Web · Chip 14:101 – a filter toggle (aria-pressed). */
export function Chip({ selected, onClick, children }: Props) {
  return (
    <button type="button" className={`${styles.chip} ${selected ? styles.on : ''}`} aria-pressed={selected} onClick={onClick}>
      {selected ? <Icon name="check" size={18} /> : null}
      {children}
    </button>
  );
}
