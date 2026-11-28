import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useMe } from '../account/api';
import { useSettings } from '../api/queries';
import { cart } from '../cart/cart';
import { lastOrder } from '../checkout/session';
import { CancelDeadline } from '../components/CancelDeadline';
import { OrderFacts, OrderItems } from '../components/OrderBlocks';
import { onDay } from '../lib/czechDays';
import { formatTime } from '../lib/format';
import { usePageMeta } from '../lib/usePageMeta';
import { useNoReferrer } from '../lib/usePrivatePage';
import { Icon } from '../ui/Icon';
import styles from './ConfirmationPage.module.css';

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Potvrzení – vyzvednutí (W-M16 / W-D05). Data from the submit answer kept in this tab. */
export function ConfirmationPage() {
  const order = lastOrder.get();
  const r = order?.reservation;
  usePageMeta(r ? `Rezervace č. ${r.number} je přijatá` : 'Potvrzení rezervace', { noindex: true });
  useNoReferrer();
  const shop = useSettings().data?.shop ?? null;
  // Signed in: the order is in the profile (P-M01), not only behind the e-mail link.
  const signedIn = Boolean(useMe().data);
  const headRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    headRef.current?.focus();
    // The order is in: empty the cart once (a reload must not clear a new cart).
    const o = lastOrder.get();
    if (o && !o.cartCleared) {
      cart.clear();
      lastOrder.set({ ...o, cartCleared: true });
    }
  }, []);

  if (!order || !r) {
    return (
      <div className={styles.missing}>
        <h1 className={styles.h2}>Potvrzení tu už není</h1>
        <p>Rezervaci najdete v e-mailu s potvrzením, odkazem «Zobrazit objednávku».</p>
        <Link to="/nabidka" className={`${styles.btn} ${styles.secondary}`}>
          Prohlédnout nabídku
        </Link>
      </div>
    );
  }

  const title = `${capital(onDay(r.pickupDate, true))} mezi ${formatTime(r.window.start)} a ${formatTime(r.window.end)} to na vás bude čekat`;
  const canCancel = r.cancelState === 'allowed';

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <div ref={headRef} tabIndex={-1} className={styles.head}>
          <p className={styles.ok}>
            <Icon name="check" size={24} /> Rezervace č. {r.number} je přijatá
          </p>
          <h1 className={styles.h1}>{title}</h1>
          <p className={styles.lead}>{`Potvrzení jsme poslali na ${order.email}.`}</p>
        </div>
        <div className={styles.mobileOnly}>
          <OrderFacts reservation={r} shop={shop} />
          <OrderItems reservation={r} total={false} />
        </div>
        <div className={styles.actions}>
          {r.icsUrl ? (
            <a href={r.icsUrl} download={`rezervace-${r.number}.ics`} rel="noreferrer" className={`${styles.btn} ${styles.secondary}`}>
              <Icon name="calendar_add_on" size={20} /> Přidat do kalendáře
            </a>
          ) : null}
          <Link to={signedIn ? `/ucet/objednavky/${r.number}` : `/o/${r.number}`} className={`${styles.btn} ${styles.secondaryOrGhost}`}>
            Zobrazit objednávku
          </Link>
          {canCancel ? (
            <Link to={`/o/${r.number}`} state={{ cancel: true }} className={`${styles.btn} ${styles.ghost}`}>
              Zrušit objednávku
            </Link>
          ) : null}
        </div>
        {shop ? (
          <CancelDeadline cancelUntil={r.cancelUntil} passed={!canCancel} phone={shop.phone} phoneHref={shop.phoneHref} suffix=", i bez přihlášení" />
        ) : null}
      </div>
      <aside className={styles.detail} aria-label="Shrnutí rezervace">
        <OrderFacts reservation={r} shop={shop} withItems />
        <img className={styles.photo} src="/img/storefront.jpg" alt="Výloha pekárny U Lípy na Lipové ulici" width={880} height={651} loading="lazy" decoding="async" />
      </aside>
    </div>
  );
}
