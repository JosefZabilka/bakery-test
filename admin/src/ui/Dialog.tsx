import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './Dialog.module.css';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Side panel (480 px, full height, right) instead of a centred dialog. */
  variant?: 'dialog' | 'panel';
  /** Width of a centred dialog in px (default 480; T-1191 category dialogs use 520/560). */
  width?: number;
};

/**
 * Dialog (w-[480px] rounded-xl shadow-xl, footer bg-gray-50 actions right) and side panel.
 * Native <dialog> + showModal(): focus trap, Esc and inert background come from the browser.
 */
export function Dialog({ open, onClose, title, children, footer, variant = 'dialog', width }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal?.();
    if (!open && el.open) el.close?.();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`${styles.dialog} ${styles[variant]}`}
      style={width && variant === 'dialog' ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {open ? (
        <div className={styles.inner}>
          <header className={`${styles.header} ${variant === 'panel' ? styles.panelHeader : ''}`}>
            <h2 id="dialog-title" className="t-section-title">
              {title}
            </h2>
            {variant === 'panel' ? (
              <button type="button" className={styles.close} onClick={onClose} aria-label="Zavřít">
                <Icon name="close" />
              </button>
            ) : null}
          </header>
          <div className={styles.body}>{children}</div>
          {footer ? <footer className={styles.footer}>{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** Side panel = Dialog variant "panel" (E-frames: add/edit product). */
export function SidePanel(props: Omit<Props, 'variant'>) {
  return <Dialog {...props} variant="panel" />;
}
