import { ApiError } from '@admin/api/client';
import { Icon } from '@admin/ui/Icon';
import { LogoMark } from '@admin/ui/LogoMark';
import { useToast } from '@admin/ui/Toast';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PinState } from '../api/types';
import { workshopApi } from '../api/workshop';
import { useLayout } from '../hooks';
import { attemptsLeft, countdown } from '../model';
import { setNotice, useNotice, useSignedIn } from '../session';
import { useSyncQueue } from '../sync/SyncContext';
import { Notice } from './Notice';
import styles from './PinScreen.module.css';

type Problem = { kind: 'invalid'; left: number } | { kind: 'locked'; until: number } | { kind: 'message'; title: string; text: string } | null;

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

function lockedFrom(pin: PinState | null): Problem {
  return pin?.retryAfterSeconds ? { kind: 'locked', until: Date.now() + pin.retryAfterSeconds * 1000 } : null;
}

/** T01–T03, T15, T16 (tablet card) and TM01–TM04 (phone full screen): 4-digit PIN, auto-submit, lock countdown. */
export function PinScreen({ pin, loadError }: { pin: PinState | null; loadError: boolean }) {
  const layout = useLayout();
  const phone = layout === 'phone';
  const notice = useNotice();
  const toast = useToast();
  const signedIn = useSignedIn();
  const queue = useSyncQueue();
  const [digits, setDigits] = useState('');
  const digitsRef = useRef('');
  const setValue = useCallback((v: string) => {
    digitsRef.current = v;
    setDigits(v);
  }, []);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [problem, setProblem] = useState<Problem>(() =>
    lockedFrom(pin) ??
    (pin && !pin.set ? { kind: 'message', title: 'PIN dílny zatím není nastavený', text: 'Nastaví ho majitel v administraci (Uživatelé a role).' } : null) ??
    (loadError ? { kind: 'message', title: 'Nepřipojeno', text: `${phone ? 'Telefon' : 'Tablet'} se nespojil se serverem. Zkontrolujte Wi-Fi a zadejte PIN znovu.` } : null),
  );
  const [now, setNow] = useState(() => Date.now());
  const locked = problem?.kind === 'locked' && problem.until > now;

  useEffect(() => {
    if (notice !== 'signed_out') return;
    toast.show({ message: `${phone ? 'Telefon' : 'Tablet'} je odhlášený` });
    setNotice(null);
  }, [notice, toast, phone]);

  useEffect(() => {
    if (problem?.kind !== 'locked') return undefined;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= problem.until) {
        setProblem(null);
        setWrong(false);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [problem]);

  const submit = useCallback(
    async (value: string) => {
      setBusy(true);
      try {
        const result = await workshopApi.signIn(value);
        signedIn(result);
        queue.resumeAuth();
      } catch (e) {
        setValue('');
        if (e instanceof ApiError && e.code === 'pin_invalid') {
          setWrong(true);
          setProblem({ kind: 'invalid', left: Number(e.extra.attemptsLeft ?? 0) });
        } else if (e instanceof ApiError && e.code === 'pin_locked') {
          setWrong(false);
          setNow(Date.now());
          setProblem({ kind: 'locked', until: Date.now() + Number(e.extra.retryAfterSeconds ?? 300) * 1000 });
        } else if (e instanceof ApiError && e.code === 'pin_not_set') {
          setProblem({ kind: 'message', title: 'PIN dílny zatím není nastavený', text: 'Nastaví ho majitel v administraci (Uživatelé a role).' });
        } else if (e instanceof ApiError && e.status === 0) {
          setProblem({ kind: 'message', title: 'Nepřipojeno', text: `${phone ? 'Telefon' : 'Tablet'} se nespojil se serverem. Zkontrolujte Wi-Fi a zadejte PIN znovu.` });
        } else {
          setProblem({ kind: 'message', title: 'Přihlášení se nepovedlo', text: e instanceof Error ? e.message : 'Zkuste to prosím znovu.' });
        }
      } finally {
        setBusy(false);
      }
    },
    [signedIn, queue, phone, setValue],
  );

  const press = useCallback(
    (key: string) => {
      if (busy || locked) return;
      setWrong(false);
      const d = digitsRef.current;
      if (key === 'back') {
        setValue(d.slice(0, -1));
        return;
      }
      if (d.length >= 4) return;
      const next = d + key;
      setValue(next);
      if (next.length === 4) void submit(next);
    },
    [busy, locked, submit, setValue],
  );

  // Hardware keyboard: digits and Backspace.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  const remainingSeconds = problem?.kind === 'locked' ? (problem.until - now) / 1000 : 0;
  const keyClass = [styles.key, phone ? styles.keyPhone : layout === 'portrait' ? styles.keyPortrait : ''].join(' ');

  return (
    <main className={phone ? styles.phone : styles.page}>
      <div className={phone ? styles.phoneBody : styles.card}>
        <div className={styles.brand}>
          <LogoMark size={40} />
          <div>
            <p className="t-section-title">Pekárna U Lípy</p>
            <p className="t-small t-muted">{phone ? 'Telefon v dílně' : 'Tablet v dílně'}</p>
          </div>
        </div>
        <div className={styles.heading}>
          <h1 className="t-tablet-title">Přihlášení do dílny</h1>
          <p className="t-tablet-body t-secondary">
            {phone ? 'Zadejte 4místný PIN dílny, stejný jako na tabletu. Přihlásíte se hned po poslední číslici.' : 'Zadejte 4místný PIN tabletu. Přihlásíte se hned po poslední číslici.'}
          </p>
        </div>

        {notice === 'expired' && !problem ? (
          <Notice tone="info" bordered={phone} title="Majitel změnil PIN. Přihlaste se znovu.">
            Nebo vypršelo přihlášení. Odškrtnuté změny zůstaly v {phone ? 'telefonu' : 'tabletu'} a odešlou se po přihlášení.
          </Notice>
        ) : null}
        {problem?.kind === 'invalid' ? (
          <Notice tone="danger" bordered={phone} title="PIN nesouhlasí">
              Zadejte ho znovu. {attemptsLeft(problem.left)}, pak se {phone ? 'přihlášení' : 'tablet'} na 5 minut zamkne.
            </Notice>
        ) : null}
        {problem?.kind === 'locked' && locked ? (
          <Notice tone="warning" bordered={phone} title={phone ? 'Přihlášení je na chvíli zamčené' : 'Tablet je na chvíli zamčený'}>
              Po 5 chybných pokusech. Zkuste to znovu za <span className={styles.timer}>{countdown(remainingSeconds)}</span>, nebo si řekněte majiteli o nový PIN.
            </Notice>
        ) : null}
        {problem?.kind === 'message' ? (
          <Notice tone="danger" bordered={phone} title={problem.title}>
              {problem.text}
            </Notice>
        ) : null}

        <div className={styles.cells} aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={[styles.cell, locked ? styles.cellLocked : wrong ? styles.cellError : i === digits.length && !busy ? styles.cellNext : ''].join(' ')}
              data-filled={i < digits.length || undefined}
            >
              {i < digits.length ? <span className={styles.dot} /> : null}
            </span>
          ))}
        </div>
        <p className="visually-hidden" aria-live="polite">
          {busy ? 'Ověřuji PIN…' : `Zadáno ${digits.length} ze 4 číslic`}
        </p>

        {phone ? <div className={styles.spacer} /> : null}
        <div className={[styles.keypad, busy ? styles.keypadBusy : ''].join(' ')} role="group" aria-label="Klávesnice PIN">
          {[0, 1, 2].map((row) => (
            <div key={row} className={styles.keyRow}>
              {KEYS.slice(row * 3, row * 3 + 3).map((k) => (
                <button key={k} type="button" className={keyClass} disabled={locked || busy} onClick={() => press(k)}>
                  {k}
                </button>
              ))}
            </div>
          ))}
          <div className={styles.keyRow}>
            <span className={[keyClass, styles.keyBlank].join(' ')} aria-hidden="true" />
            <button type="button" className={keyClass} disabled={locked || busy} onClick={() => press('0')}>
              0
            </button>
            <button type="button" className={[keyClass, styles.keyBack].join(' ')} aria-label="Smazat" disabled={locked || busy || digits.length === 0} onClick={() => press('back')}>
              <Icon name="backspace" size={28} />
            </button>
          </div>
        </div>
        <p className="t-body t-muted">Zapomněli jste PIN? Nový nastaví majitel v Uživatelích.</p>
      </div>
    </main>
  );
}
