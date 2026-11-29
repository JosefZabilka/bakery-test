import { useId, useState } from 'react';
import { nb } from '../text';
import { Icon } from './Icon';
import styles from './Accordion.module.css';

/** DS Accordion (167:190): a button with aria-expanded; the answer is a region under it. */
export function Accordion({ question, answer, defaultOpen = false, level = 3 }: { question: string; answer: string; defaultOpen?: boolean; level?: 2 | 3 }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className={styles.item}>
      <Heading className={styles.heading}>
        <button type="button" className={styles.row} aria-expanded={open} aria-controls={`${id}-a`} id={`${id}-q`} onClick={() => setOpen((o) => !o)}>
          <span className={`t-h4 ${styles.question}`}>{nb(question)}</span>
          <Icon name="expand_more" className={open ? `${styles.chevron} ${styles.open}` : styles.chevron} />
        </button>
      </Heading>
      <div id={`${id}-a`} role="region" aria-labelledby={`${id}-q`} hidden={!open} className={styles.answer}>
        <p className="t-body">{nb(answer)}</p>
      </div>
    </div>
  );
}
