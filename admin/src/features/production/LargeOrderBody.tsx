import { useQueryClient } from '@tanstack/react-query';
import { addressLabel, STAGE_WAY, timeRange } from '../delivery/model';
import { useState, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import type { ItemStage, OrderItem, OrderPart, OrderProduction, ReservationDetail } from '../../api/types';
import { czk, longDate, moment, phone, plural, pragueToday, shortDate, telHref } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Checkbox } from '../../ui/Checkbox';
import { Icon } from '../../ui/Icon';
import { Menu } from '../../ui/Menu';
import { useToast } from '../../ui/Toast';
import { flushTicks, NEXT_STAGE, partAction, sendTick, STAGE_LABEL, STAGE_TONE, useRefreshProduction, useTickQueue, useTickSync, waitingLabel } from './api';
import { allItems, withOrderStages } from './model';
import styles from './LargeOrderBody.module.css';

const clock = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });
const short = (t: string) => t.replace(/^0/, '');
const firstName = (n: string) => n.split(' ')[0] ?? n;

export type HistoryLine = { at: string; text: string };
type Conflict = { message: string; item: OrderItem | null; target: ItemStage };

/** «Hotovo do 8:00 · peče Jakub Mareš». */
function partMeta(p: OrderPart): string {
  return [p.dueTime ? `Hotovo do ${short(p.dueTime)}` : 'Bez termínu', p.baker ? `peče ${p.baker.name}` : null].filter(Boolean).join(' · ');
}

/** Next due time of a part that is not done; unsplit = the pickup window start. */
export function nextDueOf(prod: OrderProduction, windowStart: string): string {
  if (!prod.split) return prod.progress.done ? '—' : short(windowStart);
  const open = prod.parts.filter((p) => !p.progress.done);
  if (open.length === 0) return '—';
  const timed = open.map((p) => p.dueTime).filter((t): t is string => t !== null).sort();
  return timed[0] ? short(timed[0]) : short(windowStart);
}

type Props = {
  r: ReservationDetail;
  canTick: boolean;
  history: HistoryLine[];
  onSplit: () => void;
  printPart: number | null;
  onPrintPart: (id: number) => void;
};

/** V01–V05: progress, parts with item ticks (offline queue V03), side cards; print sheet (§8). */
export function LargeOrderBody({ r, canTick, history, onSplit, printPart, onPrintPart }: Props) {
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshProduction();
  const { queue, online } = useTickQueue();
  const [conflicts, setConflicts] = useState<Record<number, Conflict>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  useTickSync();

  const pending = new Map(queue.filter((q) => q.reservationId === r.id).map((q) => [q.itemId, q.status] as const));
  const prod = withOrderStages(r.production, pending);
  const closed = r.status === 'cancelled' || r.status === 'picked_up';
  const enabled = canTick && !closed;
  const items = allItems(prod);
  const waiting = queue.length;
  const key = ['reservations', 'detail', r.id];

  const setLocal = (stages: Map<number, ItemStage>) => {
    const cur = qc.getQueryData<ReservationDetail>(key);
    if (cur) qc.setQueryData(key, { ...cur, production: withOrderStages(cur.production, stages) });
  };

  const tick = async (item: OrderItem, target: ItemStage, opts: { undo?: boolean; version?: number } = {}) => {
    const from = item.status;
    setBusy(item.id);
    setConflicts((c) => Object.fromEntries(Object.entries(c).filter(([k]) => Number(k) !== item.id)));
    setLocal(new Map([[item.id, target]]));
    try {
      const out = await sendTick({ itemId: item.id, status: target, expectedVersion: opts.version ?? item.version, reservationId: r.id, label: item.name });
      if (out.kind === 'conflict') {
        setLocal(new Map([[item.id, from]]));
        setConflicts((c) => ({ ...c, [item.id]: { message: out.code === 'qty_changed' && out.item ? `Mezitím se změnil počet na ${out.item.qty} ks` : out.message, item: out.item, target } }));
      } else if (out.kind === 'ok' && !opts.undo) {
        const becameReady = out.result.order.status === 'ready' && r.status !== 'ready';
        const back = () => void tick({ ...item, status: target }, from, { undo: true });
        toast.show(
          becameReady
            ? { message: `Objednávka ${r.number} je připravená`, actionLabel: 'Vrátit', onAction: back }
            : { message: `${item.name}: ${target === 'packed' ? 'zabaleno' : target === 'baked' ? 'upečeno' : 'vráceno k upečení'}`, actionLabel: 'Vrátit', onAction: back },
        );
      }
    } catch (e) {
      setLocal(new Map([[item.id, from]]));
      toast.show({ message: e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.' });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const partDone = async (p: OrderPart, action: 'done' | 'reopen') => {
    const before = p.items.map((i) => ({ item: i, from: i.status }));
    setBusy(-p.id);
    try {
      await partAction(p.id, action);
      const others = prod.parts.filter((x) => x.id !== p.id).every((x) => x.progress.done) && prod.unassigned.every((i) => i.status === 'packed');
      const undo = () =>
        void Promise.all(before.map((b) => sendTick({ itemId: b.item.id, status: b.from, reservationId: r.id, label: b.item.name }))).finally(refresh);
      toast.show({
        message: action === 'done' ? `Část „${p.name}“ je hotová.${others ? ' Objednávka je připravená.' : ''}` : `Část „${p.name}“ je zase ve výrobě.`,
        actionLabel: 'Vrátit',
        onAction: undo,
      });
    } catch (e) {
      toast.show({ message: e instanceof ApiError && e.status !== 0 ? e.message : 'Neuloženo. Zkontrolujte připojení.' });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const doneParts = prod.parts.filter((p) => p.progress.done).length;
  const percent = prod.progress.items.total ? Math.floor((prod.progress.items.done * 100) / prod.progress.items.total) : 0;
  // Phase 6: a delivery order shows its slot and the request stage (after «jen osobně» it is pickup again).
  const delivery = r.fulfilment === 'delivery' && r.delivery ? r.delivery : null;
  const pickupWhen = `${r.pickupDate === pragueToday() ? 'dnes' : shortDate(r.pickupDate)} ${delivery ? timeRange(r.window) : `${short(r.window.start)} – ${short(r.window.end)}`}`;
  const shown = allHistory ? history : history.slice(0, 5);

  return (
    <>
      <div className={styles.screen}>
        {r.displayStatus === 'ready' ? (
          <Alert tone="success" title="Všechny části jsou hotové">
            Objednávka je připravená. {r.customer.email ? 'Zákazník dostal e-mail, že objednávka je připravená.' : r.customer.phone ? `Zákazník nemá e-mail, dejte mu vědět na ${phone(r.customer.phone)}.` : ''}
          </Alert>
        ) : null}
        {waiting > 0 ? (
          <div className={styles.offline}>
            <Alert tone="warning" title={online ? 'Odesíláme změny' : 'Jste offline'}>
              Zaškrtnutí ukládáme v zařízení a odešleme, až se spojení vrátí. {waitingLabel(waiting)}, nic se neztratí.
            </Alert>
            <Button variant="secondary" icon="refresh" onClick={() => void flushTicks().then(refresh)}>
              Zkusit odeslat
            </Button>
          </div>
        ) : null}

        <section className={styles.progressCard} aria-label="Postup výroby">
          <Stat label="Hotové položky" value={`${prod.progress.items.done} z ${prod.progress.items.total}`} />
          <Stat label="Hotové části" value={prod.split ? `${doneParts} z ${prod.parts.length}` : 'nerozděleno'} />
          <Stat label="Další termín" value={nextDueOf(prod, r.window.start)} />
          <div className={styles.barBlock}>
            <span className="t-small-strong t-secondary">Hotovo {percent} %</span>
            <span className={styles.track} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Hotovo">
              <span className={`${styles.fill} ${percent >= 100 ? styles.fillDone : ''}`} style={{ width: `${Math.max(percent, 1)}%` }} />
            </span>
          </div>
        </section>

        <div className={styles.columns}>
          <div className={styles.parts}>
            {prod.split ? (
              <>
                {prod.parts.map((p) => (
                  <PartCard key={p.id} part={p} enabled={enabled} busy={busy} conflicts={conflicts} pending={pending} onTick={tick} onPart={partDone} onEdit={onSplit} onPrint={() => onPrintPart(p.id)} />
                ))}
                {prod.unassigned.length > 0 ? (
                  <Card title="Bez části" flush>
                    <ItemTable items={prod.unassigned} enabled={enabled} busy={busy} conflicts={conflicts} pending={pending} onTick={tick} />
                  </Card>
                ) : null}
              </>
            ) : (
              <section className={styles.card}>
                <header className={styles.cardHeader}>
                  <span className={styles.cardTitles}>
                    <h2 className="t-section-title">Položky</h2>
                    <span className="t-small t-muted">Objednávka zatím není rozdělená na části</span>
                  </span>
                </header>
                {enabled ? (
                  <div className={styles.infoBand}>
                    <Icon name="call_split" className={styles.infoIcon} />
                    <span className={styles.infoText}>
                      <strong>Rozdělte velkou objednávku na části</strong>
                      <span>Každá část dostane termín a pekaře. Na výrobním listu se pak dá odškrtávat po částech.</span>
                    </span>
                    <Button icon="call_split" onClick={onSplit}>
                      Rozdělit na části
                    </Button>
                  </div>
                ) : null}
                <ItemTable items={items} enabled={enabled} busy={busy} conflicts={conflicts} pending={pending} onTick={tick} />
              </section>
            )}
          </div>

          <aside className={styles.side}>
            <SideCard title="Zákazník">
              <KV label="Jméno">{r.customer.name}</KV>
              <KV label="Telefon">{r.customer.phone ? <a href={telHref(r.customer.phone)}>{phone(r.customer.phone)}</a> : <span className="t-muted">neuvedl</span>}</KV>
              <KV label="E-mail">{r.customer.email ? <a href={`mailto:${r.customer.email}`}>{r.customer.email}</a> : <span className="t-muted">neuvedl</span>}</KV>
              {r.note ? (
                <KV label="Poznámka" plain>
                  {r.note}
                </KV>
              ) : null}
            </SideCard>
            <SideCard title="Předání">
              <KV label="Způsob">
                <span className={styles.way}>
                  <Icon name={delivery ? 'local_shipping' : 'storefront'} size={16} />
                  {delivery ? STAGE_WAY[delivery.stage] : 'Osobně na prodejně'}
                </span>
              </KV>
              {delivery ? <KV label="Kam">{addressLabel(delivery.address)}</KV> : null}
              <KV label="Kdy">{pickupWhen}</KV>
            </SideCard>
            <SideCard title="Platba">
              {delivery ? <KV label="Doprava">{delivery.feeCzk === 0 ? 'zdarma' : czk(delivery.feeCzk)}</KV> : null}
              <KV label="Celkem">{czk(delivery ? delivery.payableCzk : r.totalCzk)}</KV>
              <KV label="Platí" plain>
                {r.status === 'picked_up' ? 'zaplaceno při předání' : delivery ? 'při převzetí' : 'při vyzvednutí'}
              </KV>
            </SideCard>
            <SideCard title="Historie">
              <ol className={styles.history}>
                {shown.map((h, i) => (
                  <li key={i}>
                    <time dateTime={h.at} className="t-small t-muted">
                      {pragueToday(new Date(h.at)) === pragueToday() ? clock.format(new Date(h.at)) : shortDate(pragueToday(new Date(h.at))).split(' ').slice(1).join(' ')}
                    </time>
                    <span>{h.text}</span>
                  </li>
                ))}
              </ol>
              {history.length > 5 && !allHistory ? (
                <Button variant="text" onClick={() => setAllHistory(true)}>
                  Celá historie
                </Button>
              ) : null}
            </SideCard>
          </aside>
        </div>
      </div>

      <PrintSheet r={r} prod={r.production} only={printPart} />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <span className={styles.stat}>
      <span className="t-small t-muted">{label}</span>
      <span className="t-section-title">{value}</span>
    </span>
  );
}

function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.card}>
      <header className={styles.sideHeader}>
        <h2 className="t-section-title">{title}</h2>
      </header>
      <div className={styles.sideBody}>{children}</div>
    </section>
  );
}

function KV({ label, children, plain = false }: { label: string; children: ReactNode; plain?: boolean }) {
  return (
    <div className={styles.kv}>
      <span className="t-secondary">{label}</span>
      <span className={plain ? undefined : styles.strong}>{children}</span>
    </div>
  );
}

type TickFn = (item: OrderItem, target: ItemStage, opts?: { undo?: boolean; version?: number }) => Promise<void>;
type TableProps = { items: OrderItem[]; enabled: boolean; busy: number | null; conflicts: Record<number, Conflict>; pending: Map<number, ItemStage>; onTick: TickFn };

function PartCard({ part, enabled, busy, conflicts, pending, onTick, onPart, onEdit, onPrint }: Omit<TableProps, 'items'> & { part: OrderPart; onPart: (p: OrderPart, a: 'done' | 'reopen') => Promise<void>; onEdit: () => void; onPrint: () => void }) {
  const done = part.items.length > 0 && part.items.every((i) => i.status === 'packed');
  const some = part.items.some((i) => i.status === 'packed');
  const doneCount = part.items.filter((i) => i.status === 'packed').length;
  return (
    <section className={styles.card} aria-labelledby={`part-${part.id}`}>
      <header className={styles.cardHeader}>
        <Checkbox
          label={<span className="visually-hidden">Část je hotová: {part.name}</span>}
          checked={done}
          indeterminate={!done && some}
          disabled={!enabled || busy !== null}
          onChange={() => void onPart(part, done ? 'reopen' : 'done')}
        />
        <span className={styles.cardTitles}>
          <span className={styles.titleRow}>
            <h2 id={`part-${part.id}`} className="t-section-title">
              {part.name}
            </h2>
            <Badge tone={done ? 'success' : doneCount > 0 ? 'info' : 'neutral'}>{done ? 'Hotovo' : `${doneCount} z ${part.items.length} hotovo`}</Badge>
          </span>
          <span className="t-small t-muted">{partMeta(part)}</span>
        </span>
        {enabled ? (
          done ? (
            <Button variant="text" icon="undo" onClick={() => void onPart(part, 'reopen')} loading={busy === -part.id}>
              Vrátit do výroby
            </Button>
          ) : (
            <Button variant="secondary" icon="check" onClick={() => void onPart(part, 'done')} loading={busy === -part.id}>
              Část je hotová
            </Button>
          )
        ) : null}
        <Menu
          label={`Akce pro část ${part.name}`}
          width={200}
          items={[...(enabled ? [{ label: 'Upravit část', icon: 'edit' as const, onSelect: onEdit }] : []), { label: 'Tisknout část', icon: 'print' as const, onSelect: onPrint }]}
        />
      </header>
      <ItemTable items={part.items} enabled={enabled} busy={busy} conflicts={conflicts} pending={pending} onTick={onTick} />
    </section>
  );
}

function ItemTable({ items, enabled, busy, conflicts, pending, onTick }: TableProps) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.checkCol}>
              <span className="visually-hidden">Zabaleno</span>
            </th>
            <th scope="col">Produkt</th>
            <th scope="col" className={styles.num}>
              Množství
            </th>
            <th scope="col">Stav</th>
            <th scope="col">Hotovo kdo, kdy</th>
            <th scope="col">
              <span className="visually-hidden">Další krok</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const conflict = conflicts[i.id];
            const next = NEXT_STAGE[i.status];
            return (
              <tr key={i.id} className={conflict ? styles.conflict : undefined}>
                <td className={styles.checkCol}>
                  <Checkbox
                    label={<span className="visually-hidden">Zabaleno: {i.name}</span>}
                    checked={i.status === 'packed'}
                    disabled={!enabled || busy === i.id}
                    onChange={() => void onTick(i, i.status === 'packed' ? 'baked' : 'packed')}
                  />
                </td>
                <td>
                  <span className={i.status === 'packed' ? styles.productDone : styles.product}>{i.name}</span>
                  {conflict ? <span className={styles.conflictText}>{conflict.message}</span> : null}
                </td>
                <td className={styles.num}>{i.qty}&nbsp;ks</td>
                <td>
                  <span className={styles.badges}>
                    <Badge tone={STAGE_TONE[i.status]}>{STAGE_LABEL[i.status]}</Badge>
                    {pending.has(i.id) ? <Badge tone="warning">Čeká na odeslání</Badge> : null}
                  </span>
                </td>
                <td className="t-secondary">{i.status !== 'to_bake' && i.doneAt ? `${i.doneBy ? `${firstName(i.doneBy.name)} · ` : ''}${clock.format(new Date(i.doneAt))}` : ''}</td>
                <td className={styles.actionCell}>
                  {!enabled ? null : conflict ? (
                    <Button variant="secondary" onClick={() => void onTick(conflict.item ? { ...i, ...conflict.item } : i, conflict.target, { version: conflict.item?.version })}>
                      Označit znovu
                    </Button>
                  ) : next ? (
                    <Button variant="secondary" onClick={() => void onTick(i, next)} loading={busy === i.id} aria-label={`Označit: ${STAGE_LABEL[next]} – ${i.name}`}>
                      Označit: {STAGE_LABEL[next]}
                    </Button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Tisk výrobního listu (t1062 02 §8): A4, one block per part with pen boxes. */
function PrintSheet({ r, prod, only }: { r: ReservationDetail; prod: OrderProduction; only: number | null }) {
  const blocks = prod.split
    ? [...prod.parts.map((p) => ({ id: p.id, title: `${p.name}${p.dueTime ? ` · do ${short(p.dueTime)}` : ''}${p.baker ? ` · ${p.baker.name}` : ''}`, items: p.items })), ...(prod.unassigned.length ? [{ id: 0, title: 'Bez části', items: prod.unassigned }] : [])]
    : [{ id: 0, title: 'Položky', items: prod.unassigned }];
  const shown = only === null ? blocks : blocks.filter((b) => b.id === only);
  const lines = allItems(prod);
  return (
    <div className={styles.printSheet} aria-hidden="true">
      <header className={styles.printHeader}>
        <span>
          <strong>
            Objednávka {r.number} · {r.customer.name}
          </strong>
          <span>
            Vyzvednutí {longDate(r.pickupDate)} v {short(r.window.start)} – {short(r.window.end)}
          </span>
        </span>
        <span>Vytištěno {moment(new Date().toISOString())}</span>
      </header>
      {r.note ? <p className={styles.printNote}>Poznámka: {r.note}</p> : null}
      {shown.map((b) => (
        <section key={b.id} className={styles.printBlock}>
          <h2>{b.title}</h2>
          <table>
            <thead>
              <tr>
                <th>Produkt</th>
                <th>Množství</th>
                <th>Upečeno ☐</th>
                <th>Zabaleno ☐</th>
              </tr>
            </thead>
            <tbody>
              {b.items.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{i.qty} ks</td>
                  <td>☐</td>
                  <td>☐</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p className={styles.printFooter}>
        Celkem {lines.reduce((s, i) => s + i.qty, 0)} ks, {r.items.length} {plural(r.items.length, 'položka', 'položky', 'položek')}
      </p>
    </div>
  );
}
