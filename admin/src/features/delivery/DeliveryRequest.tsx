import { useState, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import type { DeliveryDetail, ReservationDetail } from '../../api/types';
import { pragueToday, shortDate } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import type { IconName } from '../../ui/icons';
import { Radio } from '../../ui/Radio';
import { useToast } from '../../ui/Toast';
import { useStatusAction } from '../reservations/api';
import { useDeliveryAction, usePublicDelivery, type DeliveryAction } from './api';
import { addMinutes, addressLabel, DECLINE_REASONS, defaultEtaFrom, etaLabel, longerThan, requestLine, timeRange } from './model';
import styles from './DeliveryRequest.module.css';

type Tone = 'info' | 'success' | 'neutral' | 'warning';

function Box({ tone, icon, title, children, actions }: { tone: Tone; icon: IconName; title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className={`${styles.box} ${styles[tone]}`} aria-label="Doručení">
      <Icon name={icon} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        <p className={styles.body}>{children}</p>
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </section>
  );
}

/** «so 28. 11.» or «dnes». */
export const dayWord = (date: string) => (date === pragueToday() ? 'dnes' : shortDate(date));

/**
 * D06 Žádost o doručení + the states after it (T-1069 02 §2): pending → accept / decline,
 * accepted → Na cestě / Změnit na vyzvednutí, on the way → Doručeno, declined → note.
 */
export function DeliveryRequest({ r, canManage }: { r: ReservationDetail & { delivery: DeliveryDetail }; canManage: boolean }) {
  const d = r.delivery;
  const action = useDeliveryAction();
  const undo = useStatusAction();
  const toast = useToast();
  const minimum = usePublicDelivery().data?.minOrderCzk ?? null;
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'decline' | 'dispatch' | null>(null);
  const [reason, setReason] = useState<string>(DECLINE_REASONS[0]);
  const [otherReason, setOtherReason] = useState('');
  const [etaFrom, setEtaFrom] = useState(defaultEtaFrom());
  const email = Boolean(r.customer.email);

  const run = (step: DeliveryAction, body?: Record<string, unknown>, done?: () => void) => {
    setError(null);
    action.mutate(
      { id: r.id, action: step, body },
      {
        onSuccess: () => {
          setDialog(null);
          done?.();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
      },
    );
  };
  const busy = (step: DeliveryAction) => action.isPending && action.variables?.action === step;
  const when = `${dayWord(r.pickupDate)} ${timeRange(d.slot)}`;
  const fee = d.feeCzk === 0 ? 'doprava zdarma' : `doprava ${d.feeCzk}\u00a0Kč`;
  const finalReason = reason === 'Jiný důvod' ? otherReason.trim() : reason;
  const overdue = d.stage === 'pending' && d.replyBy !== null && new Date(d.replyBy) < new Date();

  let box: ReactNode = null;
  if (d.stage === 'pending') {
    box = (
      <Box
        tone="info"
        icon="info"
        title={
          <>
            Zákazník žádá o doručení
            {overdue ? <span className={styles.overdue}> · čeká déle než {longerThan(d.replyBy ?? r.createdAt, r.createdAt)}</span> : null}
          </>
        }
        actions={
          canManage ? (
            <>
              {d.actions.decline ? (
                <Button variant="secondary" onClick={() => setDialog('decline')}>
                  Odmítnout, jen osobně
                </Button>
              ) : null}
              {d.actions.accept ? (
                <Button
                  loading={busy('accept')}
                  onClick={() => run('accept', undefined, () => toast.show({ message: email ? 'Doručení přijato. Zákazníkovi jsme poslali e-mail.' : 'Doručení přijato.' }))}
                >
                  Přijmout doručení
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        {requestLine(d, dayWord(r.pickupDate), r.totalCzk, minimum)}
      </Box>
    );
  } else if (d.stage === 'accepted') {
    box = (
      <Box
        tone="success"
        icon="check_circle"
        title="Doručení přijato"
        actions={
          canManage ? (
            <>
              {d.actions.decline ? (
                <Button variant="text" onClick={() => setDialog('decline')}>
                  Změnit na vyzvednutí
                </Button>
              ) : null}
              <Button icon="local_shipping" disabled={!d.actions.dispatch} title={d.actions.dispatch ? undefined : 'Na cestu jde objednávku poslat až v den doručení.'} onClick={() => setDialog('dispatch')}>
                Na cestě
              </Button>
            </>
          ) : undefined
        }
      >
        {addressLabel(d.address)} · {when} · {fee}.{!d.actions.dispatch && canManage ? ' «Na cestě» půjde v den doručení.' : ''}
      </Box>
    );
  } else if (d.stage === 'on_the_way') {
    box = (
      <Box
        tone="info"
        icon="local_shipping"
        title="Na cestě"
        actions={
          canManage ? (
            <>
              {d.actions.dispatch ? (
                <Button variant="text" onClick={() => setDialog('dispatch')}>
                  Změnit příjezd
                </Button>
              ) : null}
              {d.actions.delivered ? (
                <Button
                  icon="check"
                  loading={busy('delivered')}
                  onClick={() =>
                    run('delivered', undefined, () =>
                      toast.show({ message: `Objednávka ${r.number} je doručená.`, actionLabel: 'Vrátit', onAction: () => undo.mutate({ id: r.id, action: 'undo' }) }),
                    )
                  }
                >
                  Doručeno
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        Příjezd {d.eta ? etaLabel(d.eta) : ''} · {addressLabel(d.address)}
      </Box>
    );
  } else if (d.stage === 'declined') {
    box = (
      <Box tone="neutral" icon="storefront" title="Doručení odmítnuto – jen osobně">
        {d.declineReason ? `Důvod: ${d.declineReason.toLocaleLowerCase('cs')}. ` : ''}
        {email ? 'Zákazník dostal e-mail.' : 'Zákazník nemá e-mail, dejte mu vědět telefonem.'}
      </Box>
    );
  }

  return (
    <>
      {box}
      {error && !dialog ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}

      <Dialog
        open={dialog === 'decline'}
        onClose={() => setDialog(null)}
        title="Odmítnout doručení?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy('decline')}>
              Zpět
            </Button>
            <Button
              loading={busy('decline')}
              disabled={reason === 'Jiný důvod' && finalReason === ''}
              onClick={() => run('decline', { reason: finalReason }, () => toast.show({ message: email ? 'Doručení odmítnuto. Zákazník dostal e-mail.' : 'Doručení odmítnuto.' }))}
            >
              {email ? 'Odmítnout a poslat e-mail' : 'Odmítnout'}
            </Button>
          </>
        }
      >
        <div className={styles.dialogBody}>
          <fieldset className={styles.fieldset}>
            <legend className="t-label">Důvod</legend>
            {DECLINE_REASONS.map((o) => (
              <Radio key={o} name="decline-reason" label={o} value={o} checked={reason === o} onChange={() => setReason(o)} />
            ))}
          </fieldset>
          {reason === 'Jiný důvod' ? (
            <label className={styles.field}>
              <span className="t-label">Napište důvod (zákazník ho uvidí v e-mailu)</span>
              <textarea className={styles.textarea} maxLength={300} rows={2} value={otherReason} onChange={(e) => setOtherReason(e.target.value)} />
            </label>
          ) : null}
          <div className={styles.note}>
            <Icon name="info" size={16} />
            <span>Objednávka zůstane platná, zákazník si ji vyzvedne v prodejně ve stejný čas. Doprava se odečte.</span>
          </div>
          {error && dialog === 'decline' ? <Alert title="Doručení se nepodařilo odmítnout">{error}</Alert> : null}
        </div>
      </Dialog>

      <Dialog
        open={dialog === 'dispatch'}
        onClose={() => setDialog(null)}
        title={`Odjíždíte s objednávkou ${r.number}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy('dispatch')}>
              Zpět
            </Button>
            <Button
              icon="local_shipping"
              loading={busy('dispatch')}
              disabled={!/^\d{2}:\d{2}$/.test(etaFrom)}
              onClick={() => run('dispatch', { etaFrom }, () => toast.show({ message: email ? 'Na cestě. Zákazník dostal e-mail s časem příjezdu.' : 'Objednávka je na cestě.' }))}
            >
              {email ? 'Poslat zákazníkovi „Na cestě“' : 'Označit „Na cestě“'}
            </Button>
          </>
        }
      >
        <div className={styles.dialogBody}>
          <div className={styles.eta}>
            <label className={styles.field}>
              <span className="t-label">Očekávaný příjezd od</span>
              <input type="time" step={300} className={styles.time} value={etaFrom} onChange={(e) => setEtaFrom(e.target.value)} />
            </label>
            <span className={styles.etaTo}>
              <span className="t-label">do</span>
              <span className="t-body-strong">{/^\d{2}:\d{2}$/.test(etaFrom) ? addMinutes(etaFrom, d.windowMinutes) : '–'}</span>
            </span>
          </div>
          <p className="t-small t-muted">
            Okno příjezdu je {d.windowMinutes} min (Nastavení › Doručení). Adresa: {addressLabel(d.address)}.
          </p>
          {error && dialog === 'dispatch' ? <Alert title="Nepodařilo se uložit">{error}</Alert> : null}
        </div>
      </Dialog>
    </>
  );
}
