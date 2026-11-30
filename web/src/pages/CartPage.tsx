import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ReorderNote } from '../account/actions';
import { useCartCheck, useDays, useSettings } from '../api/queries';
import { cart, cartItems, cartPieces, cartTotal, useCart, type CartLine } from '../cart/cart';
import { CancelDeadline } from '../components/CancelDeadline';
import { CartChanges } from '../components/CartChanges';
import { EditBanner } from '../components/EditBanner';
import { StepHeader } from '../components/StepHeader';
import { DeliveryMeter, useDelivery } from '../delivery/DeliveryMeter';
import { dayAcc, dayGen } from '../lib/czechDays';
import { formatCzk, formatPieces, formatTime } from '../lib/format';
import { usePageMeta } from '../lib/usePageMeta';
import { Icon } from '../ui/Icon';
import { LineItem } from '../ui/LineItem';
import { Toast } from '../ui/Toast';
import styles from './CheckoutPage.module.css';
import { offersDelivery } from '../delivery/model';

/** Košík W-M07 (with the delivery meter, phase 6) / prázdný W-M08. */
export function CartPage() {
  usePageMeta('Košík', { noindex: true, description: 'Zkontrolujte rezervaci a vyberte den vyzvednutí.' });
  const state = useCart();
  const settings = useSettings();
  const days = useDays();
  const check = useCartCheck(state.date, cartItems(state), null, state.editing?.number ?? null);
  const [removed, setRemoved] = useState<CartLine | null>(null);
  // «Objednat znovu» from the profile: what didn't fit is listed, a full match gets a toast.
  const reorderNote = (useLocation().state as { reorder?: ReorderNote } | null)?.reorder;
  const [reorderToast, setReorderToast] = useState(() => (reorderNote && reorderNote.missing.length === 0 ? 'Položky z objednávky jsme dali do košíku.' : null));
  const shop = settings.data?.shop;

  // The server lowered something since it went into the cart: take its numbers and say so.
  const changedLines = check.data?.cart.changed ? check.data.cart.lines.filter((l) => l.issue !== null) : [];
  // Keep the message after the cart took the new numbers (the next check is unchanged).
  const [shownChanges, setShownChanges] = useState<typeof changedLines>(() => reorderNote?.missing ?? []);
  const changesTitle = reorderNote && reorderNote.missing.length > 0 && shownChanges === reorderNote.missing ? reorderTitle(reorderNote) : undefined;
  const [seenCheck, setSeenCheck] = useState(check.data);
  if (check.data !== seenCheck) {
    setSeenCheck(check.data);
    if (changedLines.length > 0) setShownChanges(changedLines);
  }
  useEffect(() => {
    if (check.data?.cart.changed) cart.applyCheck(check.data.cart.lines);
  }, [check.data]);

  const pieces = cartPieces(state);
  const day = days.data?.days.find((d) => d.date === state.date) ?? days.data?.days.find((d) => d.date === days.data?.firstBookable);
  const remainingOf = (id: number) => check.data?.cart.lines.find((l) => l.productId === id)?.remaining;
  const atMax = state.lines.filter((l) => {
    const r = remainingOf(l.productId);
    return r !== undefined && r !== null && l.qty >= r;
  });
  const cancelUntil = check.data ? (check.data.selfCancelEnabled ? check.data.cancelUntil : null) : (day?.cancelUntil ?? null);
  const today = settings.data?.now.slice(0, 10);
  const delivery = useDelivery(cartTotal(state));
  // Copy fixes 14/15: «převzetí» once step 2 offers delivery too.
  const cta = delivery.state === 'reached' && !state.editing ? 'Pokračovat k převzetí' : 'Pokračovat k vyzvednutí';

  return (
    <div className={styles.narrow}>
      <StepHeader step={1} backTo="/nabidka" />
      {state.editing ? (
        <div className={styles.block}>
          <EditBanner />
        </div>
      ) : null}
      {pieces === 0 ? (
        <div className={styles.emptyCart}>
          <h2 className={styles.h2}>Košík je zatím prázdný</h2>
          {day ? (
            <p className={styles.muted}>
              {`Na ${dayAcc(day.date)} můžete objednávat do ${day.orderDeadline.slice(0, 10) === today ? 'dnešních' : dayGen(day.orderDeadline.slice(0, 10))} ${formatTime(day.orderDeadline.slice(11, 16))}.`}
            </p>
          ) : null}
          <Link to="/nabidka" className={styles.primary}>
            Vybrat pečivo
          </Link>
          {shownChanges.length > 0 ? <CartChanges lines={shownChanges} title={changesTitle} /> : null}
        </div>
      ) : (
        <>
          {state.date ? (
            <p className={styles.dayLine}>
              <Icon name="calendar_add_on" size={20} /> {`Na ${dayAcc(state.date)}`}
            </p>
          ) : null}
          {shownChanges.length > 0 ? (
            <div className={styles.block}>
              <CartChanges lines={shownChanges} title={changesTitle} />
            </div>
          ) : null}
          <ul className={styles.lines} aria-label="Položky v košíku">
            {state.lines.map((l) => {
              const r = remainingOf(l.productId);
              return (
                <LineItem
                  key={l.productId}
                  name={l.name}
                  unitPriceCzk={l.unitPriceCzk}
                  qty={l.qty}
                  photoUrl={l.photo}
                  max={r === undefined ? undefined : (r ?? 99)}
                  onChangeQty={(qty) => {
                    if (qty <= 0) setRemoved(l);
                    cart.setQty(l, qty);
                  }}
                />
              );
            })}
          </ul>
          {atMax.length > 0 && state.date ? (
            <p className={styles.note}>{`${atMax.map((l) => l.name).join(', ')}: víc kusů na ${dayAcc(state.date)} nezbývá.`}</p>
          ) : null}
          {state.editing ? null : (
            <div className={styles.block}>
              <DeliveryMeter subtotal={cartTotal(state)} />
            </div>
          )}
          <div className={styles.totalBlock}>
            <div className={styles.totalRow}>
              <span className={styles.strong}>Celkem · {formatPieces(pieces)}</span>
              <span className={styles.price}>{formatCzk(cartTotal(state))}</span>
            </div>
            <p className={styles.muted}>{offersDelivery(delivery.state) ? 'Platíte až při převzetí, hotově nebo kartou.' : 'Platíte až při vyzvednutí, hotově nebo kartou.'}</p>
          </div>
          <div className={styles.actions}>
            <Link to="/vyzvednuti" className={styles.primary}>
              {cta}
            </Link>
            {shop && (check.data || day) ? <CancelDeadline cancelUntil={cancelUntil} phone={shop.phone} phoneHref={shop.phoneHref} /> : null}
          </div>
        </>
      )}
      {reorderToast && !removed ? (
        <div className={styles.toastArea}>
          <Toast message={reorderToast} onClose={() => setReorderToast(null)} />
        </div>
      ) : null}
      {removed ? (
        <div className={styles.toastArea}>
          <Toast message={`Odebráno z košíku: ${removed.name}`} actionLabel="Vrátit" onAction={() => cart.setQty(removed, removed.qty)} onClose={() => setRemoved(null)} />
        </div>
      ) : null}
    </div>
  );
}

/** «Přidali jsme 2 ze 3 položek» (Bragi's proposal for «Objednat znovu» with unavailable items). */
export function reorderTitle(note: ReorderNote): string {
  const z = [2, 3, 4, 7].includes(note.of) ? 'ze' : 'z';
  return note.added === 0 ? 'Z objednávky teď nemůžeme nic nabídnout' : `Přidali jsme ${note.added} ${z} ${note.of} položek`;
}
