import { nb } from '../text';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './FeatureCard.module.css';

/** DS Feature card (169:245), type Feature: icon tile 48 + H4 + Small. Cards in one grid row share the height. */
export function FeatureCard({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <li className={styles.card}>
      <span className={styles.tile}>
        <Icon name={icon} />
      </span>
      <h3 className="t-h4">{nb(title)}</h3>
      <p className={`t-small ${styles.text}`}>{nb(text)}</p>
    </li>
  );
}
