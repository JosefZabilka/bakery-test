import { useId, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import styles from './settings.module.css';

type SaveState = { dirty: boolean; saving: boolean; failed: boolean; savedNote: string; mobileNote?: string };

/** Title + lead, status note and «Uložit změny» (50 % and disabled while nothing changed; «Ukládáme…» while saving). */
export function SettingsHeader({ title, lead, state }: { title: string; lead: string; state: SaveState }) {
  return (
    <PageHeader
      title={title}
      lead={lead}
      actions={
        <span className={styles.headerActions}>
          <StatusNote state={state} />
          <span className={styles.desktopOnly}>
            <SaveButton state={state} />
          </span>
        </span>
      }
    />
  );
}

function StatusNote({ state, mobile = false }: { state: SaveState; mobile?: boolean }) {
  if (state.dirty || state.failed) return <span className={styles.statusDirty}>{mobile && state.mobileNote ? state.mobileNote : 'Neuložené změny'}</span>;
  return state.savedNote ? <span className="t-small t-muted">{state.savedNote}</span> : null;
}

function SaveButton({ state, size = 'md' }: { state: SaveState; size?: 'md' | 'lg' }) {
  const off = !state.dirty || state.saving;
  return (
    <Button type="submit" icon="check" size={size} fullWidth={size === 'lg'} disabled={off} aria-busy={state.saving || undefined} className={off ? styles.saveOff : undefined}>
      {state.saving ? 'Ukládáme…' : 'Uložit změny'}
    </Button>
  );
}

/** NSM02 «Lišta uložení»: sticky at the bottom on phones, note above a full-width LG button. */
export function MobileSaveBar({ state }: { state: SaveState }) {
  return (
    <div className={styles.mobileSave}>
      <StatusNote state={state} mobile />
      <SaveButton state={state} size="lg" />
    </div>
  );
}

/** Danger banner (D12/NS02/NS05): icon, title in danger/fg, body, optional action on the right. */
export function PageAlert({ title, children, action, live = true }: { title: string; children?: ReactNode; action?: ReactNode; live?: boolean }) {
  return (
    <div className={styles.alert} role={live ? 'alert' : undefined}>
      <Icon name="error" className={styles.alertIcon} />
      <span className={styles.alertText}>
        <span className={styles.alertTitle}>{title}</span>
        {children ? <span>{children}</span> : null}
      </span>
      {action}
    </div>
  );
}

/** Custom textarea frame of NS01 with the Input's label/hint/error look. */
export function Textarea({ label, hint, error, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint: string; error?: string }) {
  const id = useId();
  return (
    <div className={styles.textareaField}>
      <label htmlFor={id} className="t-label">
        {label}
      </label>
      <textarea id={id} {...rest} className={`${styles.textarea} ${error ? styles.invalid : ''}`} aria-invalid={error ? true : undefined} aria-describedby={`${id}-note`} />
      <span id={`${id}-note`} className={error ? styles.noteError : 't-small t-muted'}>
        {error ? <Icon name="error" size={16} /> : null}
        {error ?? hint}
      </span>
    </div>
  );
}

/** Card header: Section title + Small muted subtitle (the subtitle is hidden on phones, NSM02). */
export function CardTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <span className={styles.cardTitle}>
      {title}
      {sub ? <span className="t-small t-muted">{sub}</span> : null}
    </span>
  );
}

/** «Odejít bez uložení?» when leaving a dirty form (in-app navigation and tab close). */
export function LeaveGuard({ dirty, what }: { dirty: boolean; what: string }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useBeforeUnload((e) => {
    if (dirty) e.preventDefault();
  });
  return (
    <Dialog
      open={blocker.state === 'blocked'}
      onClose={() => blocker.reset?.()}
      title="Odejít bez uložení?"
      footer={
        <>
          <Button variant="secondary" onClick={() => blocker.reset?.()}>
            Zůstat
          </Button>
          <Button variant="danger" onClick={() => blocker.proceed?.()}>
            Odejít bez uložení
          </Button>
        </>
      }
    >
      <p>{what}</p>
    </Dialog>
  );
}

/** NS04 skeleton: header stays, cards become a title bar and rows of two fields. */
export function SettingsSkeleton({ title, lead, label, cards }: { title: string; lead: string; label: string; cards: number[] }) {
  const field = (
    <span className={styles.skeletonField}>
      <Skeleton width={120} height={12} />
      <Skeleton height={36} />
    </span>
  );
  return (
    <div className={styles.page} role="status" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      <SettingsHeader title={title} lead={lead} state={{ dirty: false, saving: false, failed: false, savedNote: '' }} />
      <div className={styles.columns} aria-hidden="true">
        <div className={styles.column}>
          {cards.map((rows, i) => (
            <div key={i} className={styles.skeletonCard}>
              <Skeleton width={200} height={16} />
              {Array.from({ length: rows }, (_, r) => (
                <div key={r} className={styles.row2}>
                  {field}
                  {field}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className={styles.column}>
          <div className={styles.skeletonCard}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={14} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Load error with «Zkusit znovu» (pattern of D11/NS21). */
export function LoadError({ title, lead, what, retry, retrying }: { title: string; lead: string; what: string; retry: () => void; retrying: boolean }) {
  return (
    <div className={styles.page}>
      <PageHeader title={title} lead={lead} />
      <PageAlert
        title={`${what} se nepodařilo načíst.`}
        action={
          <Button variant="secondary" icon="refresh" onClick={retry} loading={retrying}>
            Zkusit znovu
          </Button>
        }
      >
        Web dál používá naposledy uložené hodnoty.
      </PageAlert>
    </div>
  );
}

const versions = new WeakMap<object, number>();
let lastVersion = 0;
/** Key for the form: a new answer (load, save, undo) restarts it from that answer (not keyed by time, T1063 lesson). */
export function versionOf(data: object): number {
  const known = versions.get(data);
  if (known) return known;
  versions.set(data, ++lastVersion);
  return lastVersion;
}

/** Moves focus to the first invalid field after a refused save. */
export const focusFirstError = () =>
  window.setTimeout(() => {
    document.querySelector<HTMLElement>('form [aria-invalid="true"]')?.focus();
  }, 0);
