import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useMe } from '../../auth/auth';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { Channel, HistoryEntry, ReservationDetail } from '../../api/types';
import { czk, longDate, moment, phone, plural, pragueToday, shortDate, telHref } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Menu, type MenuItem } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { savePartsRequest, useBakers, useRefreshProduction } from '../production/api';
import { LargeOrderBody, type HistoryLine } from '../production/LargeOrderBody';
import { allItems } from '../production/model';
import { SplitPanel, type SplitDraft } from '../production/SplitPanel';
import { DeliveryRequest } from '../delivery/DeliveryRequest';
import { addressLabel, etaLabel, formatKm, STAGE_WAY, timeRange } from '../delivery/model';
import { lookupCustomers, OPEN_STATUSES, STATUS_LABEL, STATUS_TONE, useReservation, useStatusAction, type StatusAction } from './api';
import { createdByLabel } from '../store-sale/model';
import { DONE_MESSAGE, windowLabel, windowOver } from './ReservationsPage';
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
export function historyText(h: HistoryEntry, channel: Channel, delivery = false): string {
  const by = h.staffName ? ` (${h.staffName})` : '';
  switch (h.action) {
    case 'create':
      if (channel === 'web' && delivery) return 'Zákazník požádal o doručení';
      return channel === 'web' ? 'Rezervace vytvořena na webu' : `Rezervace zapsána z telefonu${by}`;
    case 'store_sale':
      return `Prodáno na prodejně${by}`;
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
    // Phase 5: device steps carry the note «Dílna – <pekař>» (actor system).
    case 'production_start':
      return `Začala výroba${h.note ? ` (${h.note})` : by}`;
    case 'ready_auto':
      return `Vše zabaleno, objednávka je připravená${h.note ? ` (${h.note})` : by}`;
    case 'ready_reopen':
      return `Zase ve výrobě${h.note ? ` (${h.note})` : by}`;
    case 'production_reset':
      return `Výroba vrácena na začátek${h.note ? ` (${h.note})` : by}`;
    case 'ready_manual':
      return `Označena jako připravená${by}`;
    case 'no_show':
      return `Nevyzvednuta${by}`;
    // Phase 6 (D06 history; e-mail only, no SMS – copy fix 1).
    case 'delivery_accept':
      return `Doručení přijato${by}`;
    case 'delivery_decline':
      return `Doručení odmítnuto – jen osobně${by}`;
    case 'delivery_dispatch':
      return `Na cestě${h.note ? `, ${h.note.replace(/^Dorazí /, 'příjezd ')}` : ''}${by}`;
    case 'delivered':
      return `Doručeno${by}`;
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
  const statusAction = useStatusAction();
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
    statusAction.mutate(
      { id: r.id, action, ...extra },
      {
        onSuccess: () => {
          setCancelOpen(false);
          if (action === 'undo') toast.show({ message: `Rezervace ${r.number}: změna vrácena.` });
          else if (action === 'ready') toast.show({ message: `Označeno jako připravená.${r.customer.email ? ' Zákazník dostal e-mail.' : ''}`, actionLabel: 'Vrátit', onAction: () => run('undo') });
          else toast.show({ message: `Rezervace ${r.number} ${DONE_MESSAGE[action] ?? 'je změněná'}.`, ...(action === 'restore' ? {} : { actionLabel: 'Vrátit', onAction: () => run('undo') }) });
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setRunning(null),
      },
    );
  };

  const me = useMe().data;
  const canTick = me?.permissions.includes('production.manage') ?? false;
  const qc = useQueryClient();
  const refresh = useRefreshProduction();
  const status = r.displayStatus;
  const active = OPEN_STATUSES.includes(status);
  const large = r.large || r.production.split;
  // Phase 6: a delivery order (pending/accepted); after «jen osobně» it is pickup again but keeps r.delivery.
  const delivery = r.delivery ?? null;
  const isDelivery = r.fulfilment === 'delivery' && delivery !== null;
  const decisionPending = delivery?.stage === 'pending';
  const statusLabel = isDelivery && status === 'picked_up' ? 'Doručená' : STATUS_LABEL[status];
  const statusTone = isDelivery && status === 'picked_up' ? 'success' : STATUS_TONE[status];
  const fulfilWord = isDelivery ? 'doručení' : 'vyzvednutí';
  const timeLabel = isDelivery ? timeRange(r.window) : windowLabel(r.window);
  const byCustomer = status === 'cancelled' && r.cancelSource === 'customer';
  const noShow = status === 'no_show' ? [...r.history].reverse().find((h) => h.action === 'no_show') : undefined;
  // V06 split panel; a closed panel with changes keeps its draft for «Vrátit» in the toast.
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitDraft, setSplitDraft] = useState<SplitDraft | null>(null);
  const bakers = useBakers();
  const [printPart, setPrintPart] = useState<number | null>(null);
  const print = (part: number | null) => {
    flushSync(() => setPrintPart(part));
    window.print();
  };
  const saveParts = async (parts: Parameters<typeof savePartsRequest>[1]) => {
    const wasSplit = r.production.split;
    const data = await savePartsRequest(r.id, parts);
    const cur = qc.getQueryData<ReservationDetail>(['reservations', 'detail', r.id]);
    if (cur) qc.setQueryData(['reservations', 'detail', r.id], { ...cur, production: data.production });
    setSplitOpen(false);
    setSplitDraft(null);
    refresh();
    const n = data.production.parts.length;
    // Undo only back to «not split» (that merges any split lines again); a re-split has no safe way back.
    toast.show(
      n === 0
        ? { message: `Objednávka ${r.number} už není rozdělená.` }
        : { message: `Objednávka ${r.number} je rozdělená na ${n} ${plural(n, 'část', 'části', 'částí')}.`, ...(wasSplit ? {} : { actionLabel: 'Vrátit', onAction: () => void savePartsRequest(r.id, []).then(refresh) }) },
    );
  };
  const closeSplit = (draft: SplitDraft | null) => {
    setSplitOpen(false);
    if (draft) {
      setSplitDraft(null);
      toast.show({
        message: 'Změny v rozdělení jsme zahodili.',
        actionLabel: 'Vrátit',
        onAction: () => {
          setSplitDraft(draft);
          setSplitOpen(true);
        },
      });
    }
  };
  // V01 Historie: status steps + item ticks, newest first.
  const historyLines: HistoryLine[] = [
    ...r.history.map((h) => ({ at: h.at, text: historyText(h, r.channel, delivery !== null) })),
    ...allItems(r.production)
      .filter((i) => i.status !== 'to_bake' && i.doneAt)
      .map((i) => ({ at: i.doneAt as string, text: `${i.doneBy ? `${i.doneBy.name.split(' ')[0]}: ` : ''}${i.name} ${i.status === 'packed' ? 'zabaleno' : 'upečeno'}` })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const more: MenuItem[] = [];
  if (canManage) {
    if (status === 'in_production' && large && !isDelivery) more.push({ label: 'Vydat', icon: 'check', onSelect: () => run('hand-over') });
    if (status === 'new' || status === 'confirmed' || status === 'in_production') more.push({ label: 'Označit jako připravenou', icon: 'check_circle', onSelect: () => run('ready') });
    if (active && windowOver(r)) more.push({ label: 'Nevyzvednuto', icon: 'person_off', onSelect: () => run('no-show') });
    if (active) more.push({ label: 'Zrušit rezervaci', icon: 'close', danger: true, onSelect: () => setCancelOpen(true) });
  }
  const finalReason = reason === 'Jiný důvod' ? otherReason.trim() : reason;
  const items = r.items.length;

  return (
    <div className={styles.page}>
      <PageHeader
        back={back}
        title={
          <span className={styles.title}>
            {large ? `Objednávka ${r.number} · ${r.customer.name}` : `Rezervace ${r.number}`} <Badge tone={statusTone}>{statusLabel}</Badge>
            {large ? <Badge tone="info">Velká</Badge> : null}
          </span>
        }
        lead={
          large
            ? `${isDelivery ? 'Doručení' : 'Vyzvednutí'} ${r.pickupDate === pragueToday() ? 'dnes' : shortDate(r.pickupDate)} ${timeLabel} · ${r.pieces} ks, ${items} ${plural(items, 'položka', 'položky', 'položek')}`
            : r.channel === 'store'
              ? `Prodáno na prodejně ${when(r.createdAt)}${r.createdBy ? ` · ${createdByLabel(r.createdBy)}` : ''}`
              : `Vytvořeno ${r.channel === 'web' ? 'z webu' : 'z telefonu'} ${when(r.createdAt)} · ${fulfilWord} ${r.pickupDate === pragueToday() ? 'dnes' : shortDate(r.pickupDate)} ${timeLabel}`
        }
        actions={
          <>
            {large ? (
              <Button variant="secondary" icon="print" onClick={() => print(null)}>
                Tisk výrobního listu
              </Button>
            ) : null}
            {large && canTick && active && status !== 'ready' ? (
              <Button variant="secondary" icon="call_split" onClick={() => setSplitOpen(true)}>
                Rozdělit na části
              </Button>
            ) : null}
            {canManage && !large && active ? (
              <Button variant="text" icon="close" onClick={() => setCancelOpen(true)}>
                Zrušit rezervaci
              </Button>
            ) : null}
            {canManage && active && status !== 'ready' ? (
              <ButtonLink to={`/rezervace/${r.id}/upravit`} variant="secondary" icon="edit">
                Upravit
              </ButtonLink>
            ) : null}
            {canManage && !large && (status === 'new' || status === 'confirmed' || status === 'in_production') ? (
              <Button variant="secondary" icon="check_circle" onClick={() => run('ready')} loading={running === 'ready'}>
                Označit jako připravenou
              </Button>
            ) : null}
            {canManage && !large && active && windowOver(r) ? (
              <Button variant="text" icon="person_off" onClick={() => run('no-show')} loading={running === 'no-show'}>
                Nevyzvednuto
              </Button>
            ) : null}
            {canManage && status === 'new' ? (
              // A pending delivery request is confirmed by the delivery decision (T-1069 02 §2).
              <span title={decisionPending ? 'Nejdřív přijměte nebo odmítněte doručení.' : undefined}>
                <Button icon="check" onClick={() => run('confirm')} loading={running === 'confirm'} disabled={decisionPending} aria-describedby={decisionPending ? 'confirm-hint' : undefined}>
                  Potvrdit
                </Button>
                {decisionPending ? (
                  <span id="confirm-hint" className="visually-hidden">
                    Nejdřív přijměte nebo odmítněte doručení.
                  </span>
                ) : null}
              </span>
            ) : null}
            {canManage && !isDelivery && (status === 'confirmed' || status === 'ready' || (status === 'in_production' && !large)) ? (
              <Button icon="check" onClick={() => run('hand-over')} loading={running === 'hand-over'}>
                Vydat
              </Button>
            ) : null}
            {canManage && (status === 'cancelled' || status === 'no_show') ? (
              <Button variant="secondary" icon="undo" onClick={() => run('restore')} loading={running === 'restore'}>
                Obnovit rezervaci
              </Button>
            ) : null}
            {large && more.length ? <Menu label={`Další akce: objednávka ${r.number}`} items={more} width={260} /> : null}
          </>
        }
      />
      {noShow ? (
        <p className="t-small t-muted">
          {noShow.staffName ? `Označil(a) ${noShow.staffName}` : 'Označeno'} {when(noShow.at)} · zákazníkovi se nic neposílá
        </p>
      ) : null}

      {error && !cancelOpen ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}
      {delivery && r.status !== 'cancelled' ? <DeliveryRequest r={{ ...r, delivery }} canManage={canManage} /> : null}
      {status === 'cancelled' ? (
        <Alert tone="danger" title={byCustomer ? `Zrušil zákazník ${r.cancelledAt ? when(r.cancelledAt) : ''}` : `Zrušeno ${r.cancelledAt ? when(r.cancelledAt) : ''}`}>
          {byCustomer ? 'Zákazník objednávku zrušil sám odkazem z e-mailu. ' : ''}
          {r.cancelReason ? `Důvod: ${r.cancelReason}. ` : ''}
          Položky se vrátily do denního limitu. Obnovit jde, dokud zboží zbývá.
        </Alert>
      ) : null}

      {large ? (
        <LargeOrderBody r={r} canTick={canTick} history={historyLines} onSplit={() => setSplitOpen(true)} printPart={printPart} onPrintPart={(id) => print(id)} />
      ) : (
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
            {isDelivery ? (
              <div className={styles.feeRow}>
                <span className="t-secondary">Doprava</span>
                <span>{delivery.feeCzk === 0 ? 'zdarma' : czk(delivery.feeCzk)}</span>
              </div>
            ) : null}
            <div className={styles.totalRow}>
              <span className="t-secondary">{isDelivery ? 'Celkem k zaplacení při převzetí' : 'Celkem k zaplacení při vyzvednutí'}</span>
              <span className="t-section-title">{czk(isDelivery ? delivery.payableCzk : r.totalCzk)}</span>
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
          {isDelivery ? (
            <Card title="Doručení">
              <dl className={styles.dl}>
                <Row label="Den">{longDate(r.pickupDate)}</Row>
                <Row label="Čas">{`${timeRange(delivery.slot)} (do ${delivery.windowMinutes} min od začátku)`}</Row>
                <Row label="Kam">{`${addressLabel(delivery.address)}${delivery.distanceKm === null ? '' : ` · ${formatKm(delivery.distanceKm)}\u00a0km`}`}</Row>
                {delivery.note ? <Row label="Poznámka pro řidiče"><span className={styles.plain}>{delivery.note}</span></Row> : null}
                {delivery.eta && delivery.stage === 'on_the_way' ? <Row label="Příjezd">{etaLabel(delivery.eta)}</Row> : null}
                <Row label="Způsob">
                  <span className={styles.way}>
                    <Icon name="local_shipping" size={16} />
                    {STAGE_WAY[delivery.stage]}
                  </span>
                </Row>
                <Row label="Zrušit sám">
                  <SelfCancel r={r} />
                </Row>
              </dl>
            </Card>
          ) : (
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
          )}
          <Card title="Historie">
            <ol className={styles.history}>
              {r.history.map((h) => (
                <li key={h.id}>
                  <time dateTime={h.at} className={styles.historyTime}>
                    {pragueToday(new Date(h.at)) === pragueToday() ? clock.format(new Date(h.at)) : moment(h.at)}
                  </time>
                  <span className={styles.historyText}>
                    <span>{historyText(h, r.channel, delivery !== null)}</span>
                    {h.note && (h.action === 'cancel' || h.action === 'delivery_decline') ? <span className="t-small t-muted">Důvod: {h.note}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      )}

      {large ? (
        <SplitPanel
          open={splitOpen}
          number={r.number}
          windowEnd={r.window.end}
          production={r.production}
          bakers={bakers.data ?? []}
          initial={splitDraft}
          onClose={closeSplit}
          onSave={saveParts}
        />
      ) : null}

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
  if (r.status === 'picked_up') return <span className="t-muted">{r.fulfilment === 'delivery' ? 'Doručeno' : 'Vyzvednuto'}</span>;
  if (r.cancelUntil === null || r.cancelState === 'disabled') return <span className="t-muted">Nejde (vypnuto v nastavení)</span>;
  if (r.cancelState === 'allowed') return <>do {moment(r.cancelUntil)}</>;
  return <span className="t-muted">Lhůta uplynula ({moment(r.cancelUntil)})</span>;
}
