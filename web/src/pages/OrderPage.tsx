import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { useMe } from '../account/api';
import { loginPath, registerPath } from '../account/returnTo';
import { cancelReservation, useGuestReservation, useSettings } from '../api/queries';
import type { Reservation, ReservationResponse, Shop } from '../api/types';
import { lastOrder } from '../checkout/session';
import { CancelDialog } from '../components/CancelDialog';
import { CancelPanel, panelState } from '../components/CancelPanel';
import { CancelTerms } from '../components/CancelTerms';
import { OrderFacts, OrderItems } from '../components/OrderBlocks';
import { formatMomentAt } from '../lib/format';
import { usePageMeta } from '../lib/usePageMeta';
import { useNoReferrer } from '../lib/usePrivatePage';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import styles from './OrderPage.module.css';

const STATUS: Record<Reservation['status'], { label: string; type: 'neutral' | 'warn' }> = {
  new: { label: 'Přijatá', type: 'neutral' },
  confirmed: { label: 'Přijatá', type: 'neutral' },
  picked_up: { label: 'Vyzvednutá', type: 'neutral' },
  cancelled: { label: 'Zrušená', type: 'warn' },
};

/** Reads the token once, then drops it (and «zrusit») from the address bar; it lives in memory only. */
function useTokenFromUrl(number: string): { token: string | null; openCancel: boolean } {
  const location = useLocation();
  const navigate = useNavigate();
  const [initial] = useState(() => {
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('t');
    // Same tab right after ordering: the confirmation page knows the token.
    const known = lastOrder.get()?.reservation;
    const token = fromUrl ?? (known && String(known.number) === number ? known.token : null);
    return { token, openCancel: params.get('zrusit') === '1' || (location.state as { cancel?: boolean } | null)?.cancel === true };
  });
  useEffect(() => {
    if (location.search) navigate({ pathname: location.pathname, search: '' }, { replace: true, state: null });
  }, [location.search, location.pathname, navigate]);
  return initial;
}

/** Guest order detail from the signed link (G-M01–G-M10, G-D01–G-D10). */
export function OrderPage() {
  const { number = '' } = useParams();
  usePageMeta(`Objednávka č. ${number}`, { noindex: true });
  useNoReferrer();
  const { token, openCancel } = useTokenFromUrl(number);
  const settings = useSettings();
  const shop = settings.data?.shop ?? null;
  const query = useGuestReservation(number, token);
  const error = query.error instanceof ApiError ? query.error : null;

  if (!token || error?.status === 404) return <LinkProblem kind="invalid" shop={shop} />;
  if (error?.status === 410) return <LinkProblem kind="expired" shop={shop} />;
  if (query.isPending) return <OrderSkeleton />;
  if (!query.data) {
    return (
      <div className={styles.page}>
        <div className={styles.message}>
          <Alert type="error" title="Objednávku se nepodařilo načíst">
            Zkontrolujte připojení a zkuste to znovu.
          </Alert>
          <Button variant="secondary" icon="refresh" loading={query.isFetching} onClick={() => void query.refetch()}>
            Zkusit znovu
          </Button>
        </div>
      </div>
    );
  }
  return <OrderDetail reservation={query.data.reservation} shop={query.data.shop ?? shop} token={token} number={number} openCancel={openCancel} />;
}

function OrderDetail({ reservation: r, shop, token, number, openCancel }: { reservation: Reservation; shop: Shop | null; token: string; number: string; openCancel: boolean }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [justCancelled, setJustCancelled] = useState(false);
  const [failed, setFailed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const autoOpened = useRef(false);

  // «Zrušit objednávku» from the e-mail or the confirmation page opens the dialog right away.
  useEffect(() => {
    if (openCancel && !autoOpened.current && r.cancelState === 'allowed') {
      autoOpened.current = true;
      setDialog(true);
    }
  }, [openCancel, r.cancelState]);

  const setReservation = (next: Reservation) =>
    queryClient.setQueryData<ReservationResponse>(['guest-reservation', number, token], (old) => ({ ...(old ?? {}), reservation: next }));

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await cancelReservation(r.number, token);
      setReservation(res.reservation);
      setJustCancelled(true);
      setFailed(false);
    } catch (e) {
      const current = e instanceof ApiError ? (e.extra.reservation as Reservation | undefined) : undefined;
      if (current) setReservation(current); // 409: deadline passed / already cancelled / picked up
      else setFailed(true);
    } finally {
      setBusy(false);
      setDialog(false);
      requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[role=status], [role=alert], button')?.focus());
    }
  };

  const status = STATUS[r.status];
  const state = panelState(r, { justCancelled, failed });
  const email = lastOrder.get()?.reservation.number === r.number ? lastOrder.get()?.email : null;

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div className={styles.titleRow}>
          <h1 className={styles.h1}>Objednávka č. {r.number}</h1>
          <Badge type={status.type}>{status.label}</Badge>
        </div>
        <p className={styles.small}>{`Vyzvednutí na jméno ${r.customer.name} · odesláno ${formatMomentAt(r.createdAt)}`}</p>
      </div>
      <div className={styles.columns}>
        <div className={styles.left}>
          <OrderFacts reservation={r} shop={shop} />
          <OrderItems reservation={r} />
        </div>
        <div className={styles.right} ref={panelRef}>
          <CancelPanel
            reservation={r}
            state={state}
            phone={shop?.phone ?? ''}
            phoneHref={shop?.phoneHref ?? ''}
            email={email}
            onCancel={() => {
              setFailed(false);
              setDialog(true);
            }}
          />
          {shop ? <CancelTerms phone={shop.phone} phoneHref={shop.phoneHref} /> : null}
        </div>
        <AccountCard />
        <p className={styles.note}>
          <Icon name="info" size={20} />
          Stránku otevřete jen odkazem z e-mailu, přihlášení nepotřebujete. Odkaz nikomu neposílejte: kdo ho má, může objednávku zrušit.
        </p>
      </div>
      <CancelDialog open={dialog} reservation={r} address={shop?.address ?? ''} busy={busy} onConfirm={() => void confirm()} onClose={() => setDialog(false)} />
    </div>
  );
}

/** «Chcete mít objednávky na jednom místě?» (G-M01, phase 3): only for visitors without a session. */
function AccountCard() {
  const me = useMe();
  if (me.data !== null) return null;
  return (
    <div className={styles.accountCard}>
      <p className={styles.strong}>Chcete mít objednávky na jednom místě?</p>
      <p className={styles.small}>S účtem uvidíte všechny objednávky a objednáte znovu jedním klepnutím.</p>
      <Link to={registerPath('/ucet')} className={`${styles.btnM} ${styles.secondary}`}>
        Vytvořit účet
      </Link>
    </div>
  );
}

function OrderSkeleton() {
  return (
    <div className={styles.page} aria-busy="true" aria-label="Načítáme objednávku">
      <span className={styles.skelTitle} />
      <span className={styles.skelLine} />
      <div className={styles.columns}>
        <span className={styles.skelBlock} />
        <span className={styles.skelBlock} />
      </div>
    </div>
  );
}

const PROBLEM = {
  invalid: {
    icon: 'link_off' as const,
    title: 'Tento odkaz nefunguje',
    text: 'Odkaz je neúplný nebo poškozený. Otevřete ho znovu přímo z e-mailu, nebo nám zavolejte a objednávku dohledáme.',
    foot: 'Číslo objednávky najdete v předmětu e-mailu.',
  },
  expired: {
    icon: 'schedule' as const,
    title: 'Odkaz už neplatí',
    text: 'Odkazy na objednávku platí 30 dní od vyzvednutí. Tahle objednávka je starší. Pokud máte účet, najdete ji v profilu.',
    foot: 'Potřebujete s objednávkou pomoct? Zavolejte nám, rádi poradíme.',
  },
};

/** G-M09/G-D09 invalid link, G-M10/G-D10 expired link. */
function LinkProblem({ kind, shop }: { kind: 'invalid' | 'expired'; shop: Shop | null }) {
  const p = PROBLEM[kind];
  usePageMeta(p.title, { noindex: true });
  return (
    <div className={styles.problem}>
      <div className={styles.message}>
        <span className={styles.iconCircle} aria-hidden="true">
          <Icon name={p.icon} size={32} />
        </span>
        <h1 className={styles.h1}>{p.title}</h1>
        <p className={styles.lead}>{p.text}</p>
        <div className={styles.actions}>
          {shop ? (
            <a href={shop.phoneHref} className={`${styles.btn} ${styles.primary}`}>
              <Icon name="call" size={20} /> Zavolat {shop.phone}
            </a>
          ) : null}
          <Link to={loginPath('/ucet')} className={`${styles.btn} ${styles.secondary}`}>
            Přihlásit se
          </Link>
          <Link to="/nabidka" className={`${styles.btn} ${styles.ghost}`}>
            Prohlédnout nabídku
          </Link>
        </div>
        <p className={styles.small}>{p.foot}</p>
      </div>
    </div>
  );
}
