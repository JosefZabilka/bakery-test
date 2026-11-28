import { ApiError } from '@admin/api/client';
import { Badge } from '@admin/ui/Badge';
import { Button } from '@admin/ui/Button';
import { Checkbox } from '@admin/ui/Checkbox';
import { Icon } from '@admin/ui/Icon';
import { Skeleton } from '@admin/ui/Skeleton';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { workshopApi } from '../api/workshop';
import type { Layout } from '../hooks';
import { allItems, allPacked, clock, firstName, itemsWord, overlayOrder, relativeDay, remaining, shortTime, sortParts, STATUS_BADGE, type ViewItem, type ViewOrder, type ViewPart } from '../model';
import type { Problem } from '../sync/queue';
import { useSync, useSyncQueue } from '../sync/SyncContext';
import { Notice } from './Notice';
import { useTicks } from './ticks';
import styles from './OrderDetail.module.css';

type Props = {
  id: number;
  layout: Layout;
  today: string;
  /** «2476 MŠ Kamínky» for «Další objednávka», from the list. */
  labelOf: (id: number) => string | null;
  onOpen: (id: number) => void;
  onBack: () => void;
};

export function useOrder(id: number) {
  return useQuery({ queryKey: ['order', id], queryFn: () => workshopApi.order(id), refetchInterval: 30_000 });
}

/** T04 right / T13 / TM06–TM10: header, alerts, progress, parts with item rows. */
export function OrderDetail({ id, layout, today, labelOf, onOpen, onBack }: Props) {
  const query = useOrder(id);
  const sync = useSync();
  const queue = useSyncQueue();
  const phone = layout === 'phone';
  const order = query.data ? overlayOrder(query.data, sync.queue, sync.problems) : null;
  const ticks = useTicks(order);
  const gone = query.error instanceof ApiError && query.error.status === 404;

  if (!order) {
    if (query.isError) {
      return (
        <div className={styles.detail}>
          <Notice tone="danger" large={!phone} bordered={phone} title={gone ? 'Objednávka už v seznamu není' : 'Objednávku se nepodařilo načíst'} actions={<Button size="lg" variant="secondary" icon={gone ? 'arrow_back' : 'refresh'} onClick={() => (gone ? onBack() : void query.refetch())}>{gone ? 'Zpět na objednávky' : 'Zkusit znovu'}</Button>}>
            {gone ? 'Byla zrušena nebo přesunuta na jiný den.' : 'Zkontrolujte Wi-Fi. Další pokus proběhne sám za 30 s.'}
          </Notice>
        </div>
      );
    }
    return <DetailSkeleton />;
  }

  const closed = gone || order.status === 'picked_up';
  const items = allItems(order);
  const device = phone ? 'Telefon' : 'Tablet';
  const deviceIn = phone ? 'telefonu' : 'tabletu';
  const nextLabel = order.nextOrderId ? labelOf(order.nextOrderId) : null;
  const ready = order.status === 'ready' && order.progress.done;
  const nextButton =
    ready && order.nextOrderId ? (
      <Button size="lg" icon="chevron_right" fullWidth={phone} className={styles.next} onClick={() => onOpen(order.nextOrderId as number)}>
        {nextLabel ? `Další objednávka: ${nextLabel}` : 'Další objednávka'}
      </Button>
    ) : null;
  const sortedParts = sortParts(order.parts);

  return (
    <div className={styles.detail}>
      {order.problems.map((p) => (
        <ProblemNotice key={p.id} problem={p} phone={phone} onDismiss={() => queue.dismissProblem(p.id)} />
      ))}
      {gone ? (
        <Notice tone="danger" large={!phone} bordered={phone} title={`Objednávka ${order.number} byla zrušena`}>
          Odškrtávat ji už nejde. Vraťte se na seznam objednávek.
        </Notice>
      ) : null}
      {!sync.online ? (
        <Notice
          tone="warning"
          icon="cloud_off"
          large={!phone}
          bordered={phone}
          title={`${device} je offline`}
          actions={
            <Button size="lg" variant="secondary" icon="refresh" onClick={() => void queue.flush().then(() => query.refetch())}>
              Odeslat teď
            </Button>
          }
        >
          Odškrtávejte dál. Změny zůstanou v {deviceIn} a odešlou se samy, až bude {phone ? 'signál' : 'Wi-Fi'} zpět.
        </Notice>
      ) : sync.failing ? (
        <Notice
          tone="danger"
          large={!phone}
          bordered={phone}
          title="Změny se zatím nepodařilo uložit"
          actions={
            <Button size="lg" variant="secondary" icon="refresh" onClick={() => void queue.flush()}>
              Odeslat teď
            </Button>
          }
        >
          Server teď neodpovídá. Změny zůstávají v {deviceIn} a zkusíme je odeslat znovu za chvíli.
        </Notice>
      ) : null}

      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className="t-tablet-title">
            Objednávka {order.number} · {order.customerName}
          </h2>
          <span className={styles.badges}>
            <Badge tone={STATUS_BADGE[order.status].tone}>{STATUS_BADGE[order.status].label}</Badge>
            {order.large ? <Badge tone="info">Velká</Badge> : null}
          </span>
        </div>
        <p className="t-body t-secondary">
          {order.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí'} {relativeDay(order.pickupDate, today)} {shortTime(order.window.start)} – {shortTime(order.window.end)} · {items.length} {itemsWord(items.length)}, {order.progress.pieces.total} ks
        </p>
        {order.note ? (
          <p className={styles.note}>
            <Icon name="warning" size={16} />
            <span>{order.note}</span>
          </p>
        ) : null}
      </header>

      {ready ? (
        <>
          <Notice tone="success" large={!phone} bordered={phone} title={`Objednávka je připravená k ${order.fulfilment === 'delivery' ? 'doručení' : 'vyzvednutí'}`}>
            {allPacked(items.length)}{' '}
            {order.queuedCount > 0 ? 'Zákazník dostane e-mail, až se změny odešlou.' : 'Zákazník dostal e-mail, že objednávka je připravená.'}
          </Notice>
          {phone ? (
            <div className={styles.phoneNext}>
              {nextButton}
              <Button variant="text" size="lg" icon="arrow_back" fullWidth onClick={onBack}>
                Zpět na objednávky
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {order.status === 'picked_up' ? (
        <Notice tone="info" large={!phone} bordered={phone} title="Objednávka je vyzvednutá">
          Zákazník si ji už odnesl, odškrtávat ji není potřeba.
        </Notice>
      ) : null}

      <ProgressCard order={order} />

      {order.parts.length === 0 ? (
        <section className={styles.card} aria-label="Položky">
          <div className={styles.plainHeader}>
            <h3 className="t-tablet-body">Položky</h3>
          </div>
          {order.unassigned.map((i) => (
            <ItemRow key={i.id} item={i} phone={phone} disabled={closed} ticks={ticks} />
          ))}
        </section>
      ) : (
        <>
          {sortedParts.map((p) => (
            <PartCard key={p.id} part={p} index={order.parts.indexOf(p)} phone={phone} disabled={closed} ticks={ticks} expandedByDefault={phone && ready && p === lastDone(order.parts)} />
          ))}
          {order.unassigned.length > 0 ? (
            <section className={styles.card} aria-label="Ostatní položky">
              <div className={styles.plainHeader}>
                <h3 className="t-tablet-body">Ostatní položky</h3>
              </div>
              {order.unassigned.map((i) => (
                <ItemRow key={i.id} item={i} phone={phone} disabled={closed} ticks={ticks} />
              ))}
            </section>
          ) : null}
        </>
      )}
      {!phone ? nextButton : null}
    </div>
  );
}

function lastDone(parts: ViewPart[]): ViewPart | null {
  let best: ViewPart | null = null;
  let at = '';
  for (const p of parts) {
    const t = doneAt(p.items);
    if (p.progress.done && t >= at) {
      best = p;
      at = t;
    }
  }
  return best;
}

function doneAt(items: ViewItem[]): string {
  return items.reduce((max, i) => (i.doneAt && i.doneAt > max ? i.doneAt : max), '');
}

function lastBy(items: ViewItem[]): string | null {
  const at = doneAt(items);
  return items.find((i) => i.doneAt === at)?.doneBy?.name ?? null;
}

function ProgressCard({ order }: { order: ViewOrder }) {
  const p = order.progress;
  const items = allItems(order);
  const left = p.items.total - p.items.done;
  const slot = `${shortTime(order.window.start)} – ${shortTime(order.window.end)}`;
  let line: string;
  if (p.done) {
    const at = clock(doneAt(items) || null);
    line = `Vše zabaleno${at ? ` v ${at}` : ''} · ${order.fulfilment === 'delivery' ? 'doručení' : 'vyzvednutí'} ${slot}`;
  } else {
    const next = order.parts.find((x) => !x.progress.done);
    if (next) {
      const n = order.parts.indexOf(next) + 1;
      const partLeft = next.progress.items.total - next.progress.items.done;
      line = `Další termín: Část ${n}${next.dueTime ? ` do ${shortTime(next.dueTime)}` : ''} · ${remaining(partLeft)}`;
    } else {
      line = `${order.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí'} ${slot} · ${remaining(left)}`;
    }
  }
  return (
    <section className={styles.progress} aria-label="Průběh">
      <div className={styles.progressTop}>
        <span className="t-tablet-body">
          {p.items.done} z {p.items.total} {p.items.total === 1 ? 'položky' : 'položek'} hotovo
        </span>
        <span className="t-tablet-body t-secondary">{p.percent} %</span>
      </div>
      <div className={styles.track} role="progressbar" aria-label="Hotovo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
        <span className={[styles.bar, p.done ? styles.barDone : ''].join(' ')} style={{ width: `${p.percent}%` }} />
      </div>
      <p className="t-body t-muted">{line}</p>
    </section>
  );
}

type Ticks = ReturnType<typeof useTicks>;

function PartCard({ part, index, phone, disabled, ticks, expandedByDefault }: { part: ViewPart; index: number; phone: boolean; disabled: boolean; ticks: Ticks; expandedByDefault: boolean }) {
  const [expanded, setExpanded] = useState(expandedByDefault);
  const p = part.progress;
  const done = p.done;
  const open = !done || expanded;
  const title = `Část ${index + 1}: ${part.name}`;
  const badge = done ? <Badge tone="success">Hotovo</Badge> : <Badge tone={p.items.done === 0 ? 'neutral' : 'info'}>{`${p.items.done} z ${p.items.total} hotovo`}</Badge>;
  const by = lastBy(part.items);
  const sub = done
    ? [phone ? `v ${clock(doneAt(part.items))}` : `Hotovo v ${clock(doneAt(part.items))}`, by].filter(Boolean).join(' · ')
    : [part.dueTime ? `${phone ? 'do' : 'Hotovo do'} ${shortTime(part.dueTime)}` : null, part.baker ? `${phone ? '' : 'peče '}${part.baker.name}` : null].filter(Boolean).join(' · ');
  const box = (
    <span className={styles.box}>
      {phone && done ? (
        <Icon name="check" size={28} className={styles.doneIcon} />
      ) : (
        <Checkbox
          size="lg"
          label={<span className="visually-hidden">{done ? `Vrátit do výroby: ${title}` : `Část je hotová: ${title}`}</span>}
          checked={done}
          indeterminate={!done && p.items.done > 0}
          disabled={disabled}
          onChange={() => ticks.part(part, index, done ? 'reopen' : 'done')}
        />
      )}
    </span>
  );
  const action = done ? (
    open ? (
      <Button variant={phone ? 'secondary' : 'text'} size="lg" icon="undo" disabled={disabled} fullWidth={phone} onClick={() => ticks.part(part, index, 'reopen')}>
        Vrátit do výroby
      </Button>
    ) : phone ? null : (
      <Button variant="text" size="lg" icon="keyboard_arrow_down" aria-expanded={false} onClick={() => setExpanded(true)}>
        Zobrazit
      </Button>
    )
  ) : (
    <Button variant="secondary" size="lg" icon="check" disabled={disabled} fullWidth={phone} onClick={() => ticks.part(part, index, 'done')}>
      Část je hotová
    </Button>
  );
  const heading = (
    <div className={styles.partTitle}>
      <span className={styles.partNameRow}>
        <h3 className="t-tablet-body">{title}</h3>
        {phone ? null : badge}
        {part.queued ? <Badge tone="warning">Čeká na odeslání</Badge> : null}
      </span>
      {phone ? (
        <span className={styles.partNameRow}>
          {badge}
          {sub ? <span className="t-body t-secondary">{sub}</span> : null}
        </span>
      ) : sub ? (
        <span className="t-body t-secondary">{sub}</span>
      ) : null}
    </div>
  );

  return (
    <section className={styles.card} aria-label={title}>
      {phone ? (
        <div className={[styles.partHeaderPhone, done && !open ? styles.partCollapsedPhone : ''].join(' ')}>
          <div className={styles.partHeaderRow}>
            {box}
            {done && !open ? (
              <button type="button" className={styles.expand} aria-expanded={false} onClick={() => setExpanded(true)}>
                {heading}
              </button>
            ) : (
              heading
            )}
          </div>
          {action ? <div className={styles.indent}>{action}</div> : null}
        </div>
      ) : (
        <div className={[styles.partHeader, done && !open ? styles.partCollapsed : ''].join(' ')}>
          {box}
          {heading}
          {action}
        </div>
      )}
      {open ? part.items.map((i) => <ItemRow key={i.id} item={i} phone={phone} disabled={disabled} ticks={ticks} />) : null}
    </section>
  );
}

function ItemRow({ item, phone, disabled, ticks }: { item: ViewItem; phone: boolean; disabled: boolean; ticks: Ticks }) {
  const conflict = item.problem;
  const packed = item.status === 'packed' && !conflict;
  const who = [firstName(item.doneBy?.name), clock(item.doneAt)].filter(Boolean).join(' · ');
  let state;
  if (conflict) {
    state = (
      <span className={styles.conflictLine}>
        <Icon name="error" size={16} />
        <span>{phone ? 'Neuloženo, mezitím se změnil počet' : `Neuloženo: počet se změnil na ${item.qty} ks`}</span>
      </span>
    );
  } else {
    const stage = item.status === 'to_bake' ? <span className="t-body t-muted">K upečení</span> : <Badge tone={item.status === 'packed' ? 'success' : 'info'}>{item.status === 'packed' ? 'Zabaleno' : 'Upečeno'}</Badge>;
    state = (
      <>
        <span className={styles.stateRow}>
          {stage}
          {!item.queued && !phone && who ? <span className="t-body t-muted">{who}</span> : null}
        </span>
        {item.queued ? (
          <span className={styles.queuedLine}>
            <Icon name="cloud_off" size={16} />
            <span>Čeká na odeslání{who && !phone ? ` · ${who}` : ''}</span>
          </span>
        ) : null}
        {phone && !item.queued && item.status !== 'to_bake' && who ? <span className="t-body t-muted">{packed ? `${item.qty} ks · ${who}` : who}</span> : null}
      </>
    );
  }

  const action = conflict ? (
    <Button size="lg" icon="check" disabled={disabled} fullWidth={phone} onClick={() => ticks.markAgain(item)}>
      Označit znovu
    </Button>
  ) : item.status === 'to_bake' ? (
    <Button variant="secondary" size="lg" icon="check" disabled={disabled} fullWidth={phone} onClick={() => ticks.tick(item, 'baked')}>
      Upečeno
    </Button>
  ) : item.status === 'baked' ? (
    <Button size="lg" icon="check" disabled={disabled} fullWidth={phone} onClick={() => ticks.tick(item, 'packed')}>
      Zabaleno
    </Button>
  ) : (
    <Button variant="text" size="lg" icon={phone ? undefined : 'undo'} className={phone ? styles.undoPhone : undefined} disabled={disabled} onClick={() => ticks.tick(item, 'undo')}>
      Vrátit
    </Button>
  );

  const checkbox =
    phone && conflict ? (
      <span className={styles.box} />
    ) : (
      <span className={styles.box}>
        <Checkbox size="lg" label={<span className="visually-hidden">{`Zabaleno: ${item.name}`}</span>} checked={packed} disabled={disabled} onChange={() => (packed ? ticks.tick(item, 'undo') : conflict ? ticks.markAgain(item) : ticks.tick(item, 'packed'))} />
      </span>
    );
  const name = <span className={['t-tablet-body', packed ? 't-muted' : ''].join(' ')}>{item.name}</span>;
  const qty = <span className={['t-tablet-title', styles.qty, packed ? 't-muted' : ''].join(' ')}>{item.qty} ks</span>;

  if (phone) {
    return (
      <div className={[styles.itemPhone, conflict ? styles.conflict : ''].join(' ')}>
        <div className={styles.itemPhoneRow}>
          {checkbox}
          <span className={styles.itemText}>
            {name}
            {state}
          </span>
          {packed ? action : qty}
        </div>
        {packed ? null : <div className={styles.indent}>{action}</div>}
      </div>
    );
  }
  return (
    <div className={[styles.item, conflict ? styles.conflict : ''].join(' ')}>
      {checkbox}
      <span className={styles.itemText}>
        {name}
        {state}
      </span>
      {qty}
      <span className={styles.action}>{action}</span>
    </div>
  );
}

function ProblemNotice({ problem, phone, onDismiss }: { problem: Problem; phone: boolean; onDismiss: () => void }) {
  const ok = (
    <Button variant="text" size="lg" onClick={onDismiss}>
      Rozumím
    </Button>
  );
  const common = { tone: 'danger' as const, large: !phone, bordered: phone };
  switch (problem.code) {
    case 'qty_changed':
      return (
        <Notice {...common} title={`${problem.productName} – změna se neuložila`}>
          Počet se mezitím změnil{problem.oldQty !== null && problem.newQty !== null ? ` z ${problem.oldQty} na ${problem.newQty} ks` : ''}. Zkontrolujte, kolik jich je, a označte položku znovu.
        </Notice>
      );
    case 'item_removed':
      return (
        <Notice {...common} title={`${problem.productName} už v objednávce není`} actions={ok}>
          Položku mezitím někdo z objednávky odebral. Odškrtnutí jsme zahodili.
        </Notice>
      );
    case 'order_closed':
      return (
        <Notice {...common} title={problem.orderStatus === 'picked_up' ? `Objednávka ${problem.orderNumber} už je vyzvednutá` : `Objednávka ${problem.orderNumber} byla zrušena`} actions={ok}>
          Odškrtnutí položky {problem.productName} jsme zahodili.
        </Notice>
      );
    default:
      return (
        <Notice {...common} title={`${problem.productName} – změna se neuložila`} actions={ok}>
          {problem.code === 'part_removed' ? 'Část mezitím někdo v objednávce změnil. Zkontrolujte položky a označte je znovu.' : (problem.message ?? 'Server změnu nepřijal. Označte položku znovu.')}
        </Notice>
      );
  }
}

/** T08 / TM11 detail skeleton. */
export function DetailSkeleton() {
  return (
    <div className={styles.detail} role="status" aria-busy="true">
      <span className="visually-hidden">Načítám objednávku…</span>
      <div className={styles.header} aria-hidden="true">
        <Skeleton width={420} height={28} />
        <Skeleton width={300} height={16} />
      </div>
      <div className={styles.progress} aria-hidden="true">
        <Skeleton width={220} height={24} />
        <Skeleton height={12} />
        <Skeleton width={260} height={16} />
      </div>
      <div className={styles.card} aria-hidden="true">
        <div className={styles.skeletonPart}>
          <Skeleton width={28} height={28} />
          <span className={styles.skeletonCol}>
            <Skeleton width={240} height={20} />
            <Skeleton width={180} height={14} />
          </span>
        </div>
      </div>
    </div>
  );
}
