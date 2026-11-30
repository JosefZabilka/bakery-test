import { useEffect, useRef } from 'react';
import type { Day } from '../../api/types';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import type { TimeOption } from './TimeSelect';
import { timeProblem, type TimeProblem } from './timeProblem';
import styles from './When.module.css';

/**
 * The cart's day may have passed the cutoff meanwhile: move to the first bookable day (pickup and
 * delivery alike, as the day tabs did). Returns true when no day can be booked at all.
 */
export function useCartDayStaysBookable(days: Day[] | undefined, date: string | null, changeDay: (date: string) => Promise<void>): boolean {
  const bookable = (days ?? []).filter((d) => d.open && d.bookable);
  const first = bookable[0]?.date ?? null;
  const ok = bookable.some((d) => d.date === date);
  useEffect(() => {
    if (days && first && !ok) void changeDay(first);
  }, [days, first, ok, changeDay]);
  return Boolean(days) && first === null;
}

/** A new day starts without the old day's time error; leaving the step forgets it too. */
export function useTimeProblemLifecycle(date: string | null): void {
  const seen = useRef(date);
  useEffect(() => {
    if (seen.current !== date) {
      seen.current = date;
      timeProblem.set(null);
    }
  }, [date]);
  useEffect(() => () => timeProblem.set(null), []);
}

/** K-M06 «Vyberte čas …» / K-M07 «Čas 9:00–11:00 se mezitím zaplnil. Vyberte jiný.» */
export function timeErrorText(problem: TimeProblem, options: TimeOption[], missing: string): string | undefined {
  if (!problem) return undefined;
  if (problem.kind === 'missing') return missing;
  const label = problem.label ?? options.find((o) => o.id === problem.id)?.label;
  return label ? `Čas ${label} se mezitím zaplnil. Vyberte jiný.` : 'Vybraný čas se mezitím zaplnil. Vyberte jiný.';
}

type RetryProps = { title: string; loading: boolean; onRetry: () => void };

/** K-M10 / K-D09: times failed to load; the day stays picked. */
export function WindowsError({ title, what, loading, onRetry }: RetryProps & { what: string }) {
  return (
    <Alert type="error" title={title}>
      <p className={styles.alertText}>{`Zkuste to znovu. ${what} zůstává vybraný.`}</p>
      <Button variant="secondary" size="M" icon="refresh" loading={loading} onClick={onRetry}>
        Zkusit znovu
      </Button>
    </Alert>
  );
}

/** Days failed to load (spec, not drawn): no date field, the same retry pattern. */
export function DaysError({ title, loading, onRetry }: RetryProps) {
  return (
    <Alert type="error" title={title}>
      <p className={styles.alertText}>Zkuste to znovu.</p>
      <Button variant="secondary" size="M" icon="refresh" loading={loading} onClick={onRetry}>
        Zkusit znovu
      </Button>
    </Alert>
  );
}

/** No bookable day at all (spec, not drawn). */
export function NoDayAlert() {
  return <Alert type="warning" title="V příštích dnech nemáme volný den">Zavolejte nám, domluvíme se.</Alert>;
}
