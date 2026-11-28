import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { useCancelMine, useReorder } from '../account/actions';
import { useMe, useMyReservation } from '../account/api';
import { statusOf } from '../account/orderStatus';
import { loginPath } from '../account/returnTo';
import { ApiError } from '../api/client';
import { useSettings } from '../api/queries';
import type { MyReservation, Shop } from '../api/types';
import { cart } from '../cart/cart';
import { CancelDialog } from '../components/CancelDialog';
import { CancelPanel, panelState } from '../components/CancelPanel';
import { CancelTerms } from '../components/CancelTerms';
import { OrderFacts, OrderItems } from '../components/OrderBlocks';
import { DeliveryStatus } from '../delivery/DeliveryStatus';
import { ProfileMenu } from '../components/ProfileMenu';
import { formatMomentAt } from '../lib/format';
import { usePageMeta } from '../lib/usePageMeta';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button, ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Toast } from '../ui/Toast';
import styles from './ProfileOrderPage.module.css';

/** Profil – detail objednávky (P-M01–P-M04, P-D01–P-D04): the guest page's blocks, session-authorised. */
export function ProfileOrderPage() {
  const { number = '' } = useParams();
  usePageMeta(`Objednávka č. ${number}`, { noindex: true });
  const me = useMe();
  const query = useMyReservation(number, me.data != null);
  const shop = useSettings().data?.shop ?? null;
  const error = query.error instanceof ApiError ? query.error : null;
  const edited = (useLocation().state as { edited?: 'saved' | 'unchanged' } | null)?.edited;

  // Back from «Uložit změny»: the order is saved, the cart from before comes back.
  useEffect(() => {
    if (edited && cart.get().editing?.number === Number(number)) cart.endEdit();
  }, [edited, number]);

  if (me.data === null || error?.status === 401) return <Navigate to={loginPath(`/ucet/objednavky/${number}`)} replace />;
  return (
    <div className={styles.page}>
      <ProfileMenu />
      <div className={styles.main}>
        <Link to="/ucet" className={styles.back}>
          <Icon name="arrow_back" size={20} /> Moje objednávky
        </Link>
        {me.isError || (query.isError && error?.status !== 404) ? (
          <div className={styles.message}>
            <Alert type="error" title="Objednávku se nepodařilo načíst">
              Zkontrolujte připojení a zkuste to znovu.
            </Alert>
            <Button variant="secondary" icon="refresh" loading={query.isFetching || me.isFetching} onClick={() => void (me.isError ? me.refetch() : query.refetch())}>
              Zkusit znovu
            </Button>
          </div>
        ) : error?.status === 404 ? (
          <NotFound />
        ) : query.data ? (
          <Detail reservation={query.data.reservation} shop={shop} email={me.data?.email ?? null} edited={edited} />
        ) : (
          <Skeleton />
        )}
      </div>
    </div>
  );
}

function Detail({ reservation: r, shop, email, edited }: { reservation: MyReservation; shop: Shop | null; email: string | null; edited?: 'saved' | 'unchanged' }) {
  const { cancel, busy } = useCancelMine();
  const again = useReorder();
  const [dialog, setDialog] = useState(false);
  const [justCancelled, setJustCancelled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(edited === 'saved' ? 'Změny jsme uložili. Potvrzení jsme vám poslali e-mailem.' : edited === 'unchanged' ? 'Objednávka zůstala beze změny.' : null);
  const panelRef = useRef<HTMLDivElement>(null);

  const confirm = async () => {
    if (busy) return;
    const res = await cancel(r);
    setDialog(false);
    if (res.ok) {
      setJustCancelled(true);
      setFailed(false);
    } else if (!res.reservation) {
      setFailed(true);
    }
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[role=status], [role=alert], button')?.focus());
  };

  const status = statusOf(r);
  return (
    <>
      <div className={styles.heading}>
        <div className={styles.titleRow}>
          <h1 className={styles.h1}>Objednávka č. {r.number}</h1>
          <Badge type={status.type}>{status.label}</Badge>
        </div>
        <p className={styles.small}>{`Odesláno ${formatMomentAt(r.createdAt)}`}</p>
        <DeliveryStatus reservation={r} className={styles.small} />
      </div>
      <div className={styles.columns}>
        <div className={styles.left}>
          <OrderFacts reservation={r} shop={shop} />
          <OrderItems reservation={r} />
        </div>
        <div className={styles.right} ref={panelRef}>
          <CancelPanel
            reservation={r}
            state={panelState(r, { justCancelled, failed })}
            phone={shop?.phone ?? ''}
            phoneHref={shop?.phoneHref ?? ''}
            email={email}
            onCancel={() => {
              setFailed(false);
              setDialog(true);
            }}
            onOrderAgain={() => void again.run(r.number)}
            orderAgainBusy={again.busy === r.number}
          />
          {again.error ? <Alert type="error" title={again.error.message} /> : null}
          {shop ? <CancelTerms phone={shop.phone} phoneHref={shop.phoneHref} /> : null}
        </div>
      </div>
      <CancelDialog open={dialog} reservation={r} address={shop?.address ?? ''} busy={busy} onConfirm={() => void confirm()} onClose={() => setDialog(false)} />
      {toast ? (
        <div className={styles.toastArea}>
          <Toast message={toast} onClose={() => setToast(null)} />
        </div>
      ) : null}
    </>
  );
}

function NotFound() {
  usePageMeta('Objednávku jsme nenašli', { noindex: true });
  return (
    <div className={styles.message}>
      <h1 className={styles.h1}>Objednávku jsme nenašli</h1>
      <p className={styles.lead}>Možná patří k jinému účtu.</p>
      <ButtonLink to="/ucet" variant="secondary" fullWidth="mobile">
        Moje objednávky
      </ButtonLink>
    </div>
  );
}

function Skeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Načítáme objednávku">
      <span className={styles.skelTitle} />
      <span className={styles.skelLine} />
      <span className={styles.skelBlock} />
    </div>
  );
}
