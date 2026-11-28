import type { Reservation } from '../api/types';
import { isDelivery } from '../delivery/model';
import { formatCzk, formatDay, formatPieces, formatWindow } from '../lib/format';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import styles from './CancelDialog.module.css';

type Props = { open: boolean; reservation: Reservation; address: string; busy: boolean; onConfirm: () => void; onClose: () => void };

/**
 * Dialog – zrušit objednávku 101:11177 (bottom sheet on mobile, 480 modal on desktop).
 * Výchozí / Rušíme: while the request runs the confirm button spins and nothing closes it.
 */
export function CancelDialog({ open, reservation: r, address, busy, onConfirm, onClose }: Props) {
  const delivery = isDelivery(r);
  const day = formatDay(r.pickupDate);
  return (
    <Dialog
      open={open}
      title={`Zrušit objednávku č. ${r.number}?`}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <Button fullWidth loading={busy} onClick={onConfirm}>
            {busy ? 'Rušíme objednávku…' : 'Zrušit objednávku'}
          </Button>
          <Button variant="secondary" fullWidth disabled={busy} onClick={onClose} data-autofocus>
            Ponechat objednávku
          </Button>
        </>
      }
    >
      <div className={styles.summary}>
        <p className={styles.strong}>{`${day.charAt(0).toUpperCase()}${day.slice(1)}, ${formatWindow(r.window.start, r.window.end)} · ${delivery ? 'doručení' : 'vyzvednutí'}`}</p>
        <p className={styles.small}>
          {delivery ? `${r.delivery.address.street} · ${formatPieces(r.pieces)} · ${formatCzk(r.delivery.payableCzk)}` : `${address} · ${formatPieces(r.pieces)} · ${formatCzk(r.totalCzk)}`}
        </p>
      </div>
      <p className={styles.text}>Pečivo pro vás přestaneme držet a nabídneme ho ostatním. Zrušení nejde vrátit.</p>
    </Dialog>
  );
}
