import { Link } from 'react-router';
import type { Reservation } from '../api/types';
import { atTime, formatDay, formatMoment, formatMomentAt } from '../lib/format';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import styles from './CancelPanel.module.css';

export type PanelState = 'allowed' | 'just_cancelled' | 'deadline_passed' | 'cancelled' | 'picked_up' | 'error';

/** Panel state from the server's cancelState plus what just happened on this page. */
export function panelState(r: Reservation, local: { justCancelled: boolean; failed: boolean }): PanelState {
  if (local.justCancelled && r.cancelState === 'cancelled') return 'just_cancelled';
  if (local.failed && r.cancelState === 'allowed') return 'error';
  if (r.cancelState === 'disabled') return 'deadline_passed';
  return r.cancelState;
}

type Props = {
  reservation: Reservation;
  state: PanelState;
  phone: string;
  phoneHref: string;
  /** E-mail the cancel confirmation went to, when this tab knows it (never sent by the API). */
  email?: string | null;
  onCancel: () => void;
  /** Where «Objednat znovu» leads (phase 1: the offer). */
  orderAgainHref?: string;
  /** Profile (phase 3): «Objednat znovu» puts the items into the cart instead of linking. */
  onOrderAgain?: () => void;
  orderAgainBusy?: boolean;
};

/**
 * Zrušení objednávky – panel 101:11090, the one cancel component for the guest page now and the
 * profile in phase 3. States: Lze zrušit · Zrušeno · Po lhůtě · Už zrušená · Vyzvednutá · Chyba.
 */
export function CancelPanel({ reservation: r, state, phone, phoneHref, email, onCancel, orderAgainHref = '/nabidka', onOrderAgain, orderAgainBusy = false }: Props) {
  const call = (variant: 'secondary' | 'ghost') => (
    <a href={phoneHref} className={`${styles.btn} ${styles[variant]}`}>
      <Icon name="call" size={20} /> Zavolat {phone}
    </a>
  );
  const again = (variant: 'primary' | 'secondary') =>
    onOrderAgain ? (
      <Button variant={variant} icon="refresh" fullWidth loading={orderAgainBusy} onClick={onOrderAgain}>
        Objednat znovu
      </Button>
    ) : (
    <Link to={orderAgainHref} className={`${styles.btn} ${styles[variant]}`}>
      <Icon name="refresh" size={20} /> Objednat znovu
    </Link>
  );
  return (
    <section className={styles.panel} aria-labelledby="cancel-panel-h">
      <h2 id="cancel-panel-h" className={styles.title}>
        Zrušení objednávky
      </h2>
      {state === 'allowed' && r.cancelUntil ? (
        <>
          <p className={styles.deadline}>
            <Icon name="schedule" size={20} /> {`Zrušit můžete sami do ${formatMoment(r.cancelUntil)}.`}
          </p>
          <p className={styles.small}>Potom už pečivo chystáme a zrušit jde jen telefonem.</p>
          <Button variant="secondary" icon="close" fullWidth onClick={onCancel} aria-haspopup="dialog">
            Zrušit objednávku
          </Button>
        </>
      ) : null}
      {state === 'just_cancelled' ? (
        <>
          <Alert type="success" title={`Objednávka č. ${r.number} je zrušená`}>
            {email ? `Potvrzení jsme poslali na ${email}.` : 'Potvrzení jsme vám poslali e-mailem.'}
          </Alert>
          {again('primary')}
        </>
      ) : null}
      {state === 'deadline_passed' ? (
        <>
          <Alert type="warning" title="Online už zrušit nejde">
            {r.cancelUntil && r.cancelState === 'deadline_passed'
              ? `Lhůta skončila ${prepDay(r.cancelUntil)} ${formatDay(r.cancelUntil.slice(0, 10))} ${atTime(r.cancelUntil.slice(11, 16))} a pečivo už pro vás chystáme.`
              : 'Pečivo už pro vás chystáme.'}
          </Alert>
          <p className={styles.small}>Potřebujete objednávku změnit nebo zrušit? Zavolejte nám, domluvíme se.</p>
          {call('secondary')}
        </>
      ) : null}
      {state === 'cancelled' ? (
        <>
          <Alert type="info" title="Objednávka je zrušená">
            {`${r.cancelledAt ? `Zrušeno ${prepDay(r.cancelledAt)} ${formatMomentAt(r.cancelledAt)}. ` : ''}Pečivo jsme nabídli ostatním.`}
          </Alert>
          {again('primary')}
        </>
      ) : null}
      {state === 'picked_up' ? (
        <>
          <Alert type="success" title="Objednávku jste vyzvedli">
            {`${capital(prepDay(r.pickupDate))} ${formatDay(r.pickupDate)}. Děkujeme a dobrou chuť.`}
          </Alert>
          <p className={styles.small}>Vyzvednutou objednávku už zrušit nejde.</p>
          {again('secondary')}
        </>
      ) : null}
      {state === 'error' ? (
        <>
          <Alert type="error" title="Objednávku se nepodařilo zrušit">
            Pořád platí. Zkuste to znovu, nebo nám zavolejte.
          </Alert>
          <Button icon="refresh" fullWidth onClick={onCancel} aria-haspopup="dialog">
            Zkusit znovu
          </Button>
          {call('ghost')}
        </>
      ) : null}
    </section>
  );
}

/** «v» / «ve» before a short weekday («ve st 2. 12.», «v pá 27. 11.»). */
function prepDay(isoMomentOrDate: string): string {
  const d = formatDay(isoMomentOrDate.slice(0, 10));
  return d.startsWith('st') || d.startsWith('čt') ? 've' : 'v';
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

