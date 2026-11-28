import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useMe } from '../../auth/auth';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { HistoryEntry, ReservationDetail } from '../../api/types';
import { czk, longDate, moment, phone, plural, pragueToday, shortDate, telHref } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { lookupCustomers, STATUS_LABEL, STATUS_TONE, useReservation, useStatusAction, type StatusAction } from './api';
import { DONE_MESSAGE, windowLabel } from './ReservationsPage';
import styles from './ReservationDetailPage.module.css';

/** R08 reason options (Bragi T-974 suggestion); «Jiný důvod» opens a text field. */
export const CANCEL_REASONS = ['Zákazník zrušil telefonicky', 'Zboží došlo', 'Prodejna je zavřená', 'Jiný důvod'] as const;

const clock = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });
/** «dnes v 8:02» / «so 28. 11. v 8:02». */
function when(iso: string): string {
  const day = pragueToday(new Date(iso));
  return `${day === pragueToday() ? 'dnes' : shortDate(day)} v ${clock.format(new Date(iso))}`;
}

/** R06 history line text (T-963: a customer cancel reads «Zrušil zákazník na webu»). */
export function historyText(h: HistoryEntry, channel: 'web' | 'phone'): string {
  const by = h.staffName ? ` (${h.staffName})` : '';
  switch (h.action) {
    case 'create':
      return channel === 'web' ? 'Rezervace vytvořena na webu' : `Rezervace zapsána z telefonu${by}`;
    case 'confirm':
      return `Potvrzena${by}`;
    case 'hand_over':
      return `Vydána zákazníkovi${by}`;
    case 'cancel':
      return h.actor === 'customer' ? 'Zrušil zákazník na webu' : `Zrušena${by}`;
    case 'restore':
      return `Obnovena${by}`;
    case 'undo':
      return `Krok vrácen${by}: ${h.from ? STATUS_LABEL[h.from] : ''} → ${STATUS_LABEL[h.to]}`;
    case 'edit':
      return `Upravena${by}`;
    default:
      return STATUS_LABEL[h.to];
  }
}

export function ReservationDetailPage() {
  const id = Number(useParams().id);
  const query = useReservation(id);
  const r = query.data;
  useEffect(() => {
    document.title = r ? `Rezervace ${r.number} · Pekárna U Lípy` : 'Rezervace · Pekárna U Lípy';
  }, [r]);

  const back = (
    <Link to="/rezervace" className={styles.back}>
      <Icon name="arrow_back" size={16} />
      Zpět na rezervace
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.kv}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Detail({ r, back }: { r: ReservationDetail; back: ReactNode }) {
  // Pekař sees the detail read-only (no reservations.manage); the API refuses the writes anyway.
  const canManage = useMe().data?.permissions.includes('reservations.manage') ?? false;
  const status = useStatusAction();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState<string>(CANCEL_REASONS[0]);
  const [otherReason, setOtherReason] = useState('');
  const [running, setRunning] = useState<StatusAction | null>(null);
  // «Rezervací 5 (poslední 13. 11.)»: the customer lookup the phone form uses.
  const known = useQuery({
    queryKey: ['customers', 'lookup', r.customer.phone ?? '', r.customer.email ?? ''],
    queryFn: async () => (await lookupCustomers(r.customer.phone ? { phone: r.customer.phone } : { email: r.customer.email ?? '' }))[0] ?? null,
    enabled: Boolean(r.customer.phone || r.customer.email),
    staleTime: 60_000,
  });

  const run = (action: StatusAction, extra?: { reason?: string }) => {
    setError(null);
    setRunning(action);
    status.mutate(
      { id: r.id, action, ...extra },
      {
        onSuccess: () => {
          setCancelOpen(false);
          if (action === 'undo') toast.show({ message: `Rezervace ${r.number}: změna vrácena.` });
          else toast.show({ message: `Rezervace ${r.number} ${DONE_MESSAGE[action] ?? 'je změněná'}.`, ...(action === 'restore' ? {} : { actionLabel: 'Vrátit', onAction: () => run('undo') }) });
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setRunning(null),
      },
    );
  };

  const active = r.status === 'new' || r.status === 'confirmed';
  const byCustomer = r.status === 'cancelled' && r.cancelSource === 'customer';
  const finalReason = reason === 'Jiný důvod' ? otherReason.trim() : reason;
  const items = r.items.length;

  return (
    <div className={styles.page}>
      <PageHeader
        back={back}
        title={
          <span className={styles.title}>
            Rezervace {r.number} <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          </span>
        }
        lead={`Vytvořeno ${r.channel === 'web' ? 'z webu' : 'z telefonu'} ${when(r.createdAt)} · vyzvednutí ${r.pickupDate === pragueToday() ? 'dnes' : shortDate(r.pickupDate)} ${windowLabel(r.window)}`}
        actions={
          canManage ? (
          <>
            {active ? (
              <Button variant="text" icon="close" onClick={() => setCancelOpen(true)}>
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
              <Button icon="check" onClick={() => run('hand-over')} loading={running === 'hand-over'}>
                Vydat
              </Button>
            ) : null}
            {r.status === 'cancelled' ? (
              <Button variant="secondary" icon="undo" onClick={() => run('restore')} loading={running === 'restore'}>
                Obnovit rezervaci
              </Button>
            ) : null}
          </>
          ) : undefined
        }
      />

      {error && !cancelOpen ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}
      {r.status === 'cancelled' ? (
        <Alert tone="danger" title={byCustomer ? `Zrušil zákazník ${r.cancelledAt ? when(r.cancelledAt) : ''}` : `Zrušeno ${r.cancelledAt ? when(r.cancelledAt) : ''}`}>
          {byCustomer ? 'Zákazník objednávku zrušil sám odkazem z e-mailu. ' : ''}
          {r.cancelReason ? `Důvod: ${r.cancelReason}. ` : ''}
          Položky se vrátily do denního limitu. Obnovit jde, dokud zboží zbývá.
        </Alert>
      ) : null}

      <div className={styles.grid}>
        <div className={styles.main}>
          <Card
            flush
            title={
              <span className={styles.cardTitle}>
                Položky
                <span className="t-small t-muted">
                  {items} {plural(items, 'položka', 'položky', 'položek')} · {r.pieces}&nbsp;ks
                </span>
              </span>
            }
          >
            <table className={styles.items}>
              <caption className="visually-hidden">Položky rezervace</caption>
              <thead>
                <tr>
                  <th scope="col">Produkt</th>
                  <th scope="col">Množství</th>
                  <th scope="col">Cena za ks</th>
                  <th scope="col">Celkem</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.productId}>
                    <td>{r.status === 'cancelled' ? <s>{i.name}</s> : i.name}</td>
                    <td>{i.qty}&nbsp;ks</td>
                    <td>{czk(i.unitPriceCzk)}</td>
                    <td>{czk(i.lineTotalCzk)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className={styles.totalRow}>
              <span className="t-secondary">Celkem k zaplacení při vyzvednutí</span>
              <span className="t-section-title">{czk(r.totalCzk)}</span>
            </div>
          </Card>
          {r.note ? (
            <Card title="Poznámka zákazníka">
              <p className={styles.noteText}>{r.note}</p>
            </Card>
          ) : null}
        </div>

        <div className={styles.side}>
          <Card title="Zákazník">
            <dl className={styles.dl}>
              <Row label="Jméno">{r.customer.name}</Row>
              <Row label="Telefon">{r.customer.phone ? <a href={telHref(r.customer.phone)}>{phone(r.customer.phone)}</a> : <span className="t-muted">neuvedl</span>}</Row>
              <Row label="E-mail">{r.customer.email ? <a href={`mailto:${r.customer.email}`}>{r.customer.email}</a> : <span className="t-muted">neuvedl</span>}</Row>
              {known.data ? (
                <Row label="Rezervací">
                  <span className={styles.plain}>
                    {known.data.reservations}
                    {known.data.lastPickupDate ? ` (poslední ${shortDate(known.data.lastPickupDate).split(' ').slice(1).join(' ')})` : ''}
                  </span>
                </Row>
              ) : null}
            </dl>
          </Card>
          <Card title="Vyzvednutí">
            <dl className={styles.dl}>
              <Row label="Den">{longDate(r.pickupDate)}</Row>
              <Row label="Čas">{windowLabel(r.window)}</Row>
              <Row label="Způsob">
                <span className={styles.way}>
                  <Icon name="storefront" size={16} />
                  Osobně na prodejně
                </span>
              </Row>
              <Row label="Zrušit sám">
                <SelfCancel r={r} />
              </Row>
            </dl>
          </Card>
          <Card title="Historie">
            <ol className={styles.history}>
              {r.history.map((h) => (
                <li key={h.id}>
                  <time dateTime={h.at} className={styles.historyTime}>
                    {pragueToday(new Date(h.at)) === pragueToday() ? clock.format(new Date(h.at)) : moment(h.at)}
                  </time>
                  <span className={styles.historyText}>
                    <span>{historyText(h, r.channel)}</span>
                    {h.note ? <span className="t-small t-muted">Důvod: {h.note}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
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
            <Button variant="danger" onClick={() => run('cancel', { reason: finalReason || undefined })} loading={running === 'cancel'}>
              Zrušit rezervaci
            </Button>
          </>
        }
      >
        <div className={styles.dialogBody}>
          <p className="t-secondary">Položky se vrátí do denního limitu a na webu budou znovu k dispozici. Zrušenou rezervaci můžete obnovit, dokud zboží zbývá.</p>
          <label className={styles.field}>
            <span className="t-label">{r.customer.email ? 'Důvod (zákazník ho uvidí v e-mailu)' : 'Důvod'}</span>
            <span className={styles.selectWrap}>
              <select value={reason} onChange={(e) => setReason(e.target.value)} className={styles.select}>
                {CANCEL_REASONS.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <Icon name="keyboard_arrow_down" className={styles.chevron} />
            </span>
          </label>
          {reason === 'Jiný důvod' ? (
            <label className={styles.field}>
              <span className="t-label">Napište důvod</span>
              <textarea className={styles.reason} maxLength={300} rows={2} value={otherReason} onChange={(e) => setOtherReason(e.target.value)} />
            </label>
          ) : null}
          <p className="t-small t-muted">
            {r.customer.email ? 'Zákazník dostane e-mail o zrušení.' : r.customer.phone ? `Zákazník nemá e-mail, dejte mu vědět na ${phone(r.customer.phone)}.` : ''}
          </p>
          {error && cancelOpen ? <Alert title="Rezervaci se nepodařilo zrušit">{error}</Alert> : null}
        </div>
      </Dialog>
    </div>
  );
}

/** The order's own self-cancel deadline (stored at submit/edit; settings changes don't move it). */
function SelfCancel({ r }: { r: ReservationDetail }) {
  if (r.status === 'cancelled') return <span className={styles.plain}>{r.cancelSource === 'customer' ? 'Zrušil zákazník' : 'Zrušila prodejna'}</span>;
  if (r.status === 'picked_up') return <span className="t-muted">Vyzvednuto</span>;
  if (r.cancelUntil === null || r.cancelState === 'disabled') return <span className="t-muted">Nejde (vypnuto v nastavení)</span>;
  if (r.cancelState === 'allowed') return <>do {moment(r.cancelUntil)}</>;
  return <span className="t-muted">Lhůta uplynula ({moment(r.cancelUntil)})</span>;
}
