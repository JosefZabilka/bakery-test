import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './Toast.module.css';

type ToastInput = { message: string; actionLabel?: string; onAction?: () => void };
type ToastItem = ToastInput & { id: number };
type Ctx = { show: (toast: ToastInput) => void };

const ToastContext = createContext<Ctx | null>(null);

export const TOAST_MS = 6000;

/** Admin · Toast 3:128 – bottom centre, 6 s, «Vrátit» action, pauses on hover/focus. `max` 1 = a new toast replaces the old (workshop). */
export function ToastProvider({ children, max = 3, regionClassName }: { children: ReactNode; max?: number; regionClassName?: string }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const show = useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    setItems((list) => [...(max > 1 ? list.slice(-(max - 1)) : []), { ...toast, id }]);
  }, [max]);
  const remove = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const value = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={[styles.region, regionClassName ?? ''].join(' ').trim()} aria-live="polite">
        {items.map((t) => (
          <ToastView key={t.id} item={t} onClose={() => remove(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastView({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setTimeout(() => close.current(), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [paused]);
  return (
    <div className={styles.toast} role="status" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <Icon name="check" />
      <span className={styles.message}>{item.message}</span>
      {item.actionLabel && item.onAction ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            item.onAction?.();
            onClose();
          }}
        >
          {item.actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function useToast(): Ctx {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast needs <ToastProvider>');
  return ctx;
}
