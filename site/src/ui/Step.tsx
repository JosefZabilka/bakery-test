import { nb } from '../text';
import styles from './Step.module.css';

/** DS Step (169:259): number in a 48 brand circle + H4 title + Body text. Vertical (desktop rows) or Horizontal. */
export function Step({ n, title, text, layout = 'responsive' }: { n: number; title: string; text?: string; layout?: 'vertical' | 'horizontal' | 'responsive' }) {
  return (
    <li className={`${styles.step} ${styles[layout]}`}>
      <span className={`t-h3 ${styles.number}`} aria-hidden="true">
        {n}
      </span>
      <div className={styles.text}>
        <h3 className="t-h4">
          <span className="visually-hidden">{n}. </span>
          {nb(title)}
        </h3>
        {text ? <p className={`t-body ${styles.body}`}>{nb(text)}</p> : null}
      </div>
    </li>
  );
}
