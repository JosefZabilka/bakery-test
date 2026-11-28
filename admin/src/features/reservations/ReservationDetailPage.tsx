import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { ReservationDetail } from '../../api/types';
import { czk, longDate, moment, phone, telHref } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { CHANNEL_LABEL, historyLabel, STATUS_LABEL, STATUS_TONE, useReservation, useStatusAction, type StatusAction } from './api';
import styles from './ReservationDetailPage.module.css';

const DONE: Partial<Record<StatusAction, string>> = { confirm: 'potvrzena', 'hand-over': 'vydána', cancel: 'zrušena', restore: 'obnovena' };

/** R06 detail, R08 cancel dialog, Obnovit; customer cancel shows "Zrušil zákazník" (T-963). */
export function ReservationDetailPage() {
  const id = Number(useParams().id);
  const query = useReservation(id);
  const r = query.data;
  useEffect(() => {
    document.title = r ? `Rezervace ${r.number} · Pekárna U Lípy` : 'Rezervace · Pekárna U Lípy';
  }, [r]);

  const back = (
    <Link to="/rezervace" className={styles.back}>
      <Icon name="arrow_back" />
      Rezervace
    </Link>
  );

  if (query.isPending) {
    return (
      <div className={styles.page}>
        <PageHeader title="Rezervace" back={back} />
        <SkeletonRows rows={6} label="Načítáme rezervaci…" />
      </div>
    );
  }
  if (query.isError || !r) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className={styles.page}>
        <PageHeader title="Rezervace" back={back} />
        <Alert title={notFound ? 'Rezervace neexistuje' : 'Rezervaci se nepodařilo načíst'}>
          {notFound ? 'Možná je odkaz špatně. Vraťte se na seznam rezervací.' : query.error?.message}{' '}
          {notFound ? null : (
            <Button variant="text" icon="refresh" onClick={() => void query.refetch()}>
              Zkusit znovu
            </Button>
          )}
        </Alert>
      </div>
    );
  }
  return <Detail r={r} back={back} />;
}

function Detail({ r, back }: { r: ReservationDetail; back: React.ReactNode }) {
  const status = useStatusAction();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [running, setRunning] = useState<StatusAction | null>(null);

  const run = (action: StatusAction, extra?: { reason?: string }) => {
    setError(null);
    setRunning(action);
    status.mutate(
      { id: r.id, action, ...extra },
      {
        onSuccess: () => {
          setCancelOpen(false);
          setReason('');
          if (action === 'undo') {
            toast.show({ message: `Rezervace ${r.number}: krok vrácen` });
          } else {
            toast.show({ message: `Rezervace ${r.number} ${DONE[action] ?? 'změněna'}`, actionLabel: action === 'restore' ? undefined : 'Vrátit', onAction: action === 'restore' ? undefined : () => run('undo') });
          }
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setRunning(null),
      },
    );
  };

  const active = r.status === 'new' || r.status === 'confirmed';
  const byCustomer = r.status === 'cancelled' && r.cancelSource === 'customer';
  const cancelEntry = [...r.history].reverse().find((h) => h.action === 'cancel');

  return (
    <div className={styles.page}>
      <PageHeader
        back={back}
        title={
          <span className={styles.title}>
            Rezervace {r.number} <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          </span>
        }
        lead={`${r.customer.name} · ${longDate(r.pickupDate)}, ${r.window.start.replace(/^0/, '')}–${r.window.end.replace(/^0/, '')}`}
        actions={
          <>
            {active ? (
              <Button variant="text" icon="close" onClick={() => setCancelOpen(true)} className={styles.dangerText}>
                Zrušit rezervaci
              </Button>
            ) : null}
            {active ? (
              <ButtonLink to={`/rezervace/${r.id}/upravit`} variant="secondary" icon="edit">
                Upravit
              </ButtonLink>
            ) : null}
            {r.status === 'new' ? (
              <Button icon="check" onClick={() => run('confirm')} loading={running === 'confirm'}>
                Potvrdit
              </Button>
            ) : null}
            {r.status === 'confirmed' ? (
              <Button onClick={() => run('hand-over')} loading={running === 'hand-over'}>
                Vydat zákazníkovi
              </Button>
            ) : null}
            {r.status === 'cancelled' ? (
              <Button variant="secondary" icon="undo" onClick={() => run('restore')} loading={running === 'restore'}>
                Obnovit rezervaci
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}

      {r.status === 'cancelled' ? (
        <Alert tone="danger" title={byCustomer ? `Zrušil zákazník · ${r.cancelledAt ? moment(r.cancelledAt) : ''}` : `Zrušeno · ${r.cancelledAt ? moment(r.cancelledAt) : ''}`}>
          {byCustomer ? 'Zákazník zrušil objednávku sám přes odkaz v e-mailu. ' : cancelEntry?.staffName ? `Zrušil(a) ${cancelEntry.staffName}. ` : ''}
          {r.cancelReason ? `Důvod: ${r.cancelReason}. ` : ''}
          Položky se vrátily do denní nabídky. Obnovit jde, dokud jsou kusy volné.
        </Alert>
      ) : null}

      <div className={styles.grid}>
        <div className={styles.main}>
          <Card title="Položky" flush>
            <table className={styles.items}>
              <caption className="visually-hidden">Položky rezervace</caption>
              <thead>
                <tr>
                  <th scope="col">Produkt</th>
                  <th scope="col" className={styles.num}>
                    Ks
                  </th>
                  <th scope="col" className={styles.num}>
                    Cena/ks
                  </th>
                  <th scope="col" className={styles.num}>
                    Celkem
                  </th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.productId}>
                    <td>{r.status === 'cancelled' ? <s>{i.name}</s> : i.name}</td>
                    <td className={styles.num}>{i.qty}</td>
                    <td className={styles.num}>{czk(i.unitPriceCzk)}</td>
                    <td className={styles.num}>{czk(i.lineTotalCzk)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Celkem</th>
                  <td className={styles.num}>{r.pieces}&nbsp;ks</td>
                  <td />
                  <td className={`${styles.num} t-body-strong`}>{czk(r.totalCzk)}</td>
                </tr>
              </tfoot>
            </table>
            <p className={styles.payNote}>Platí se při vyzvednutí.</p>
          </Card>

          <Card title="Historie stavů">
            <ol className={styles.history}>
              {r.history.map((h) => (
                <li key={h.id} className={styles.historyItem}>
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.historyText}>
                    <span className="t-body-strong">{historyLabel(h.action, h.actor, h.to)}</span>
                    <span className="t-small t-secondary">
                      {moment(h.at)}
                      {h.actor === 'customer' ? ' · zákazník' : h.staffName ? ` · ${h.staffName}` : h.actor === 'system' ? ' · systém' : ''}
                      {h.action !== 'create' && h.from !== h.to ? ` · ${h.from ? STATUS_LABEL[h.from] : '–'} → ${STATUS_LABEL[h.to]}` : ''}
                    </span>
                    {h.note ? <span className="t-small">Důvod: {h.note}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className={styles.side}>
          <Card title="Zákazník">
            <dl className={styles.dl}>
              <dt>Jméno</dt>
              <dd>{r.customer.name}</dd>
              <dt>Telefon</dt>
              <dd>{r.customer.phone ? <a href={telHref(r.customer.phone)}>{phone(r.customer.phone)}</a> : <span className="t-secondary">neuvedl</span>}</dd>
              <dt>E-mail</dt>
              <dd>{r.customer.email ? <a href={`mailto:${r.customer.email}`}>{r.customer.email}</a> : <span className="t-secondary">neuvedl</span>}</dd>
            </dl>
          </Card>
          <Card title="Vyzvednutí">
            <dl className={styles.dl}>
              <dt>Den</dt>
              <dd>{longDate(r.pickupDate)}</dd>
              <dt>Čas</dt>
              <dd>
                {r.window.start.replace(/^0/, '')}–{r.window.end.replace(/^0/, '')}
              </dd>
              <dt>Zdroj</dt>
              <dd>{CHANNEL_LABEL[r.channel]}</dd>
              <dt>Vytvořeno</dt>
              <dd>{moment(r.createdAt)}</dd>
              {r.note ? (
                <>
                  <dt>Poznámka</dt>
                  <dd className={styles.noteText}>{r.note}</dd>
                </>
              ) : null}
            </dl>
          </Card>
          <Card title="Zrušení zákazníkem">
            <SelfCancel r={r} />
          </Card>
        </div>
      </div>

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Zrušit rezervaci ${r.number}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)} disabled={running === 'cancel'}>
              Ponechat rezervaci
            </Button>
            <Button variant="danger" onClick={() => run('cancel', { reason: reason.trim() || undefined })} loading={running === 'cancel'}>
              Zrušit rezervaci
            </Button>
          </>
        }
      >
        <div className={styles.dialogBody}>
          <p>
            {r.customer.name} · {longDate(r.pickupDate)}, {r.window.start.replace(/^0/, '')}–{r.window.end.replace(/^0/, '')} · {r.pieces}&nbsp;ks · {czk(r.totalCzk)}
          </p>
          <p className="t-secondary">
            Položky se vrátí do denní nabídky.{' '}
            {r.customer.email ? 'Zákazník dostane e-mail o zrušení.' : r.customer.phone ? `Zákazník nemá e-mail, dejte mu vědět na ${phone(r.customer.phone)}.` : ''}
          </p>
          <label className={styles.reasonLabel} htmlFor="cancel-reason">
            Důvod (nepovinné)
          </label>
          <textarea id="cancel-reason" className={styles.reason} maxLength={300} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Např. zákazník volal, že nepřijde" />
          {error && cancelOpen ? <Alert title="Rezervaci se nepodařilo zrušit">{error}</Alert> : null}
        </div>
      </Dialog>
    </div>
  );
}

/** The order's own self-cancel deadline (stored at submit/edit; settings changes don't move it). */
function SelfCancel({ r }: { r: ReservationDetail }) {
  if (r.status === 'cancelled') {
    return <p className="t-body">{r.cancelSource === 'customer' ? `Zrušil zákazník ${r.cancelledAt ? moment(r.cancelledAt) : ''}.` : 'Zrušeno prodejnou.'}</p>;
  }
  if (r.cancelUntil === null || r.cancelState === 'disabled') {
    return <p className="t-body t-secondary">Zákazník tuto objednávku sám zrušit nemůže (rušení zákazníkem bylo vypnuté). Zrušení jen po telefonu.</p>;
  }
  if (r.cancelState === 'allowed') {
    return (
      <p className="t-body">
        Zrušit sám může do <strong>{moment(r.cancelUntil)}</strong>.
      </p>
    );
  }
  return (
    <p className="t-body t-secondary">
      Lhůta uplynula {moment(r.cancelUntil)}. Zákazník už může zrušit jen po telefonu.
    </p>
  );
}
