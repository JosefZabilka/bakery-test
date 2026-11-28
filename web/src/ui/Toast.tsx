import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import styles from './Toast.module.css';

type Props = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
  /** 6 s by default (design rule: undo toast instead of confirm dialogs). */
  duration?: number;
};

/** Web toast (measured from W-M21): rye bar, «Vrátit» in wheat; pauses while hovered or focused. */
export function Toast({ message, actionLabel, onAction, onClose, duration = 6000 }: Props) {
  const [paused, setPaused] = useState(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setTimeout(() => close.current(), duration);
    return () => window.clearTimeout(timer);
  }, [paused, duration]);

  return (
    <div
      className={styles.toast}
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon name="check" size={20} />
      <span className={styles.message}>{message}</span>
      {actionLabel && onAction ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            onAction();
            onClose();
          }}
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
