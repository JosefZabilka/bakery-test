import { icons, type IconName } from './icons';
import styles from './Icon.module.css';

type Props = { name: IconName; size?: number; className?: string; spin?: boolean };

/** Decorative icon (aria-hidden); the control around it carries the accessible name. */
export function Icon({ name, size = 24, className, spin = false }: Props) {
  return (
    <svg
      className={[styles.icon, spin ? styles.spin : '', className ?? ''].join(' ').trim()}
      width={size}
      height={size}
      viewBox="0 -960 960 960"
      aria-hidden="true"
      focusable="false"
    >
      <path d={icons[name]} />
    </svg>
  );
}
