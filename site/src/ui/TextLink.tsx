import type { ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './TextLink.module.css';

/** DS Link (165:182): Body strong text/link, optional trailing arrow 18. */
export function TextLink({ href, arrow = true, children, className }: { href: string; arrow?: boolean; children: ReactNode; className?: string }) {
  return (
    <a href={href} className={[styles.link, className ?? ''].join(' ').trim()}>
      <span>{children}</span>
      {arrow ? <Icon name="arrow_forward" size={18} /> : null}
    </a>
  );
}
