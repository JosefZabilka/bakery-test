import { Link } from 'react-router';
import { useCartCheck } from '../api/queries';
import type { Day, Product, Shop } from '../api/types';
import { cart, cartItems, cartPieces, cartTotal, useCart } from '../cart/cart';
import { DeliveryMeter, useDelivery } from '../delivery/DeliveryMeter';
import { dayAcc } from '../lib/czechDays';
import { formatCzk, formatPieces } from '../lib/format';
import { LineItem } from '../ui/LineItem';
import { CancelDeadline } from './CancelDeadline';
import styles from './CartSidebar.module.css';
import { offersDelivery } from '../delivery/model';

/** W-D03 «kosik» sidebar (desktop only): lines, delivery meter, total, «Pokračovat k …», Lhůta zrušení. */
export function CartSidebar({ day, shop, productsById }: { day: Day | null; shop: Shop | null; productsById: Map<number, Product> }) {
  const state = useCart();
  const pieces = cartPieces(state);
  // Cart's own deadline (large-order rule) comes from the server.
  const check = useCartCheck(state.date, cartItems(state), null, state.editing?.number ?? null);
  const cancelUntil = check.data ? (check.data.selfCancelEnabled ? check.data.cancelUntil : null) : (day?.cancelUntil ?? null);
  const delivery = useDelivery(cartTotal(state));

  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <h2 className={styles.title}>Košík</h2>
        {state.date ? <span className={styles.muted}>{`na ${dayAcc(state.date)}`}</span> : null}
      </div>
      {pieces === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>Košík je zatím prázdný</p>
          {day ? <p className={styles.muted}>{`Vyberte pečivo na ${dayAcc(day.date)}`}</p> : null}
        </div>
      ) : (
        <>
          <ul className={styles.lines}>
            {state.lines.map((l) => {
              const p = productsById.get(l.productId);
              return (
                <LineItem
                  key={l.productId}
                  name={l.name}
                  unitPriceCzk={l.unitPriceCzk}
                  qty={l.qty}
                  photoUrl={l.photo}
                  max={p ? (p.remaining ?? 99) : undefined}
                  onChangeQty={(qty) => cart.setQty(l, qty)}
                />
              );
            })}
          </ul>
          {state.editing ? null : <DeliveryMeter subtotal={cartTotal(state)} />}
          <div className={styles.total}>
            <span className={styles.strong}>Celkem · {formatPieces(pieces)}</span>
            <span className={styles.price}>{formatCzk(cartTotal(state))}</span>
          </div>
          <p className={styles.muted}>{offersDelivery(delivery.state) ? 'Platíte až při převzetí, hotově nebo kartou.' : 'Platíte až při vyzvednutí, hotově nebo kartou.'}</p>
          <Link to="/vyzvednuti" className={styles.cta}>
            {delivery.state === 'reached' && !state.editing ? 'Pokračovat k převzetí' : 'Pokračovat k vyzvednutí'}
          </Link>
          {shop && (check.data || day) ? <CancelDeadline cancelUntil={cancelUntil} phone={shop.phone} phoneHref={shop.phoneHref} /> : null}
        </>
      )}
    </div>
  );
}
