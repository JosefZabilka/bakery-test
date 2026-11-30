import { ApiError } from '@admin/api/client';
import { Icon } from '@admin/ui/Icon';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { workshopApi } from '../api/workshop';
import type { Layout } from '../hooks';
import {
  allItems,
  allPacked,
  bulkOf,
  itemMeta,
  itemsWord,
  ORDER_BADGE,
  orderStage,
  overlayOrder,
  partSub,
  pieces,
  progressLine,
  relativeDay,
  shortTime,
  sortParts,
  type ViewItem,
  type ViewPart,
} from '../model';
import type { Problem } from '../sync/queue';
import { useSync, useSyncQueue } from '../sync/SyncContext';
import { Button } from '../ui/Button';
import { ProgressBar, Skel, StageIndicator, StatusBadge } from '../ui/kit';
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

type Ticks = ReturnType<typeof useTicks>;

/** DL01–DL07 / DP02–DP04 / DM02–DM07: alerts, header, progress, parts with one next-step button per item. */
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
          <Notice
            tone="danger"
            phone={phone}
            title={gone ? 'Objednávka už v seznamu není' : 'Objednávku se nepodařilo načíst'}
            actions={
              <Button variant="secondary" icon={gone ? 'arrow_back' : 'refresh'} fullWidth={phone} onClick={() => (gone ? onBack() : void query.refetch())}>
                {gone ? 'Objednávky' : 'Zkusit znovu'}
              </Button>
            }
          >
            {gone ? 'Byla zrušena nebo přesunuta na jiný den.' : 'Zkontrolujte Wi-Fi. Další pokus proběhne sám za 30 s.'}
          </Notice>
        </div>
      );
    }
    return <DetailSkeleton />;
  }

  const stage = orderStage(gone ? 'cancelled' : order.status, order.progress);
  const closed = stage === 'picked_up' || stage === 'cancelled';
  const ready = stage === 'ready';
  const items = allItems(order);
  const device = phone ? 'Telefon' : 'Tablet';
  const deviceIn = phone ? 'telefonu' : 'tabletu';
  const kind = order.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí';
  const nextLabel = order.nextOrderId ? labelOf(order.nextOrderId) : null;
  const sortedParts = sortParts(order.parts);
  const nextPart = order.parts.find((p) => !p.progress.done);
  const nextLine = !closed && !ready && nextPart ? `Další: Část ${order.parts.indexOf(nextPart) + 1}${nextPart.dueTime ? ` do ${shortTime(nextPart.dueTime)}` : ''}` : null;
  const meta = [`${kind} ${relativeDay(order.pickupDate, today)} ${shortTime(order.window.start)} – ${shortTime(order.window.end)}`, `${items.length} ${itemsWord(items.length)}, ${pieces(order.progress.pieces.total)}`, order.large ? 'velká objednávka' : null].filter(Boolean).join(' · ');

  return (
    <div className={styles.detail}>
      {order.problems.map((p) => (
        <ProblemNotice key={p.id} problem={p} phone={phone} onDismiss={() => queue.dismissProblem(p.id)} />
      ))}
      {stage === 'cancelled' ? (
        <Notice tone="danger" phone={phone} title={`Objednávka ${order.number} byla zrušena`}>
          Odškrtávat ji už nejde. Vyberte jinou objednávku.
        </Notice>
      ) : null}
      {stage === 'picked_up' ? (
        <Notice tone="info" phone={phone} title="Objednávka je vyzvednutá">
          Zákazník si ji už odnesl, odškrtávat není potřeba.
        </Notice>
      ) : null}
      {!sync.online ? (
        <Notice
          tone="warning"
          icon="cloud_off"
          phone={phone}
          title={`${device} je offline`}
          actions={
            <Button variant="secondary" icon="refresh" fullWidth={phone} onClick={() => void queue.flush().then(() => query.refetch())}>
              Odeslat teď
            </Button>
          }
        >
          Odškrtávejte dál. Změny zůstanou v {deviceIn} a odešlou se samy, až bude {phone ? 'signál' : 'Wi-Fi'} zpět.
        </Notice>
      ) : sync.failing ? (
        <Notice
          tone="danger"
          phone={phone}
          title="Změny se zatím nepodařilo uložit"
          actions={
            <Button variant="secondary" icon="refresh" fullWidth={phone} onClick={() => void queue.flush()}>
              Odeslat teď
            </Button>
          }
        >
          Server teď neodpovídá. Změny zůstávají v {deviceIn} a zkusíme je odeslat znovu za chvíli.
        </Notice>
      ) : null}

      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={phone ? 't-h3' : 't-h2'}>
            {order.number} · {order.customerName}
          </h2>
          <StatusBadge tone={ORDER_BADGE[stage].tone}>{ORDER_BADGE[stage].label}</StatusBadge>
        </div>
        <p className={[phone ? 't-small-l' : 't-body-l', 't-secondary'].join(' ')}>{meta}</p>
        {order.note ? (
          <p className={styles.note}>
            <Icon name="warning" size={20} />
            <span>{order.note}</span>
          </p>
        ) : null}
      </header>

      {!closed ? (
        <section className={styles.progress} aria-label="Průběh">
          <div className={styles.progressTop}>
            <span className="t-body-l-strong">{progressLine(order.progress)}</span>
            {nextLine ? <span className="t-small-l t-secondary">{nextLine}</span> : null}
          </div>
          <ProgressBar done={order.progress.items.done} total={order.progress.items.total} thick label="Zabaleno" />
        </section>
      ) : null}

      {ready ? (
        <Notice
          tone="success"
          phone={phone}
          title={`Objednávka je připravená k ${order.fulfilment === 'delivery' ? 'doručení' : 'vyzvednutí'}`}
          actions={
            order.nextOrderId ? (
              <Button icon="arrow_forward" iconPosition="end" fullWidth={phone} onClick={() => onOpen(order.nextOrderId as number)}>
                {nextLabel ? `Další objednávka: ${nextLabel}` : 'Další objednávka'}
              </Button>
            ) : null
          }
        >
          {allPacked(items.length)} {order.queuedCount > 0 ? 'Zákazník dostane e-mail, až se změny odešlou.' : 'Zákazník dostal e-mail.'}
        </Notice>
      ) : null}

      {order.parts.length === 0 ? (
        <ItemsCard title="Položky" items={order.unassigned} phone={phone} closed={closed} ticks={ticks} />
      ) : (
        <>
          {sortedParts.map((p) => (
            <PartCard key={p.id} part={p} index={order.parts.indexOf(p)} phone={phone} closed={closed} ticks={ticks} />
          ))}
          {order.unassigned.length > 0 ? <ItemsCard title="Ostatní položky" items={order.unassigned} phone={phone} closed={closed} ticks={ticks} /> : null}
        </>
      )}
    </div>
  );
}

/** Ghost bulk shortcut of a card header («Vše upečeno (N)» / «Vše zabaleno (N)»), or null. */
function bulkButton(items: ViewItem[], label: string, phone: boolean, ticks: Ticks) {
  const bulk = bulkOf(items);
  if (!bulk || bulk.kind === 'done') return null;
  const text = bulk.kind === 'baked' ? `Vše upečeno (${bulk.count})` : `Vše zabaleno (${bulk.count})`;
  return (
    <Button variant="text" icon="check" fullWidth={phone} aria-label={`${bulk.kind === 'baked' ? 'Vše upečeno' : 'Vše zabaleno'} – ${label}`} onClick={() => ticks.bulk(items, label, bulk.kind)}>
      {text}
    </Button>
  );
}

/** Card of items outside parts («Položky» when the order has no parts). */
function ItemsCard({ title, items, phone, closed, ticks }: { title: string; items: ViewItem[]; phone: boolean; closed: boolean; ticks: Ticks }) {
  const action = closed ? null : bulkButton(items, title, phone, ticks);
  return (
    <section className={styles.card} aria-label={title}>
      <div className={[styles.partHeader, styles.open].join(' ')}>
        <div className={styles.partTitle}>
          <h3 className="t-h4">{title}</h3>
        </div>
        {action && !phone ? action : null}
      </div>
      {action && phone ? <div className={[styles.bulkRow, styles.open].join(' ')}>{action}</div> : null}
      {items.map((i) => (
        <ItemRow key={i.id} item={i} phone={phone} closed={closed} ticks={ticks} />
      ))}
    </section>
  );
}

function PartCard({ part, index, phone, closed, ticks }: { part: ViewPart; index: number; phone: boolean; closed: boolean; ticks: Ticks }) {
  const [expanded, setExpanded] = useState(false);
  const done = part.progress.done;
  const open = !done || expanded;
  const label = `Část ${index + 1}`;
  const title = `${label} · ${part.name}`;
  const sub = partSub(part);
  let action = null;
  if (done && !open) {
    action = phone ? null : (
      <Button variant="text" icon="keyboard_arrow_down" iconPosition="end" aria-expanded={false} aria-label={`Zobrazit – ${title}`} onClick={() => setExpanded(true)}>
        Zobrazit
      </Button>
    );
  } else if (done && !closed) {
    action = (
      <Button variant="text" icon="undo" fullWidth={phone} aria-label={`Vrátit do výroby – ${title}`} onClick={() => ticks.reopen(part, index)}>
        Vrátit do výroby
      </Button>
    );
  } else if (!closed) {
    action = bulkButton(part.items, label, phone, ticks);
  }
  const heading = (
    <span className={styles.partTitle}>
      <h3 className="t-h4">{title}</h3>
      <span className="t-small-l t-secondary">{sub}</span>
    </span>
  );
  const headerClass = [styles.partHeader, done ? styles.done : styles.open].join(' ');

  return (
    <section className={styles.card} aria-label={title}>
      {phone && done && !open ? (
        <button type="button" className={[headerClass, styles.expand].join(' ')} aria-expanded={false} onClick={() => setExpanded(true)}>
          <StageIndicator stage="packed" />
          {heading}
          <span className={styles.chevron}>
            <Icon name="keyboard_arrow_down" />
          </span>
        </button>
      ) : (
        <div className={headerClass}>
          {done ? <StageIndicator stage="packed" /> : null}
          {heading}
          {action && !phone ? action : null}
        </div>
      )}
      {action && phone ? <div className={[styles.bulkRow, done ? styles.done : styles.open].join(' ')}>{action}</div> : null}
      {open ? part.items.map((i) => <ItemRow key={i.id} item={i} phone={phone} closed={closed} ticks={ticks} />) : null}
    </section>
  );
}

/** One item: indicator · name + meta · quantity · the ONE next step (none when the order is closed). */
function ItemRow({ item, phone, closed, ticks }: { item: ViewItem; phone: boolean; closed: boolean; ticks: Ticks }) {
  const conflict = item.problem;
  const packed = item.status === 'packed' && !conflict;
  let action = null;
  if (!closed) {
    if (conflict) {
      action = (
        <Button icon="check" fullWidth={phone} aria-label={`Označit znovu: ${item.name}`} onClick={() => ticks.markAgain(item)}>
          Označit znovu
        </Button>
      );
    } else if (item.status === 'to_bake') {
      action = (
        <Button variant="secondary" icon="check" fullWidth={phone} aria-label={`Upečeno: ${item.name}`} onClick={() => ticks.tick(item, 'baked')}>
          Upečeno
        </Button>
      );
    } else if (item.status === 'baked') {
      action = (
        <Button variant="secondary" icon="check" fullWidth={phone} aria-label={`Zabaleno: ${item.name}`} onClick={() => ticks.tick(item, 'packed')}>
          Zabaleno
        </Button>
      );
    } else {
      action = (
        <Button variant="text" icon="undo" aria-label={`Vrátit: ${item.name}`} onClick={() => ticks.tick(item, 'undo')}>
          Vrátit
        </Button>
      );
    }
  }

  let meta;
  if (conflict) {
    meta = (
      <span className={styles.conflictLine}>
        <Icon name="error" size={16} />
        <span>{phone ? `Neuloženo, počet je teď ${pieces(item.qty)}` : `Neuloženo: počet se změnil na ${pieces(item.qty)}`}</span>
      </span>
    );
  } else if (item.queued) {
    meta = (
      <span className={styles.queuedLine}>
        <Icon name="cloud_off" size={16} />
        <span>{itemMeta(item)}</span>
      </span>
    );
  } else {
    meta = <span className="t-small-l t-muted">{phone && packed ? `${pieces(item.qty)} · ${itemMeta(item)}` : itemMeta(item)}</span>;
  }
  const qtyInMeta = phone && packed && !item.queued;
  const text = (
    <span className={styles.itemText}>
      <span className={['t-body-l-strong', packed ? 't-secondary' : ''].join(' ')}>{item.name}</span>
      {meta}
    </span>
  );
  const qty = <span className={['t-h3', styles.qty, packed ? 't-muted' : ''].join(' ')}>{pieces(item.qty)}</span>;
  const rowClass = [phone ? styles.itemPhone : styles.item, conflict ? styles.conflict : ''].join(' ');

  if (phone) {
    const inline = packed && action;
    return (
      <div className={rowClass}>
        <div className={styles.itemPhoneRow}>
          <StageIndicator stage={item.status} />
          {text}
          {qtyInMeta ? null : qty}
          {inline ? action : null}
        </div>
        {action && !inline ? <div className={styles.phoneAction}>{action}</div> : null}
      </div>
    );
  }
  return (
    <div className={rowClass}>
      <StageIndicator stage={item.status} />
      {text}
      {qty}
      {closed ? null : <span className={styles.action}>{action}</span>}
    </div>
  );
}

function ProblemNotice({ problem, phone, onDismiss }: { problem: Problem; phone: boolean; onDismiss: () => void }) {
  const ok = (
    <Button variant="text" onClick={onDismiss}>
      Rozumím
    </Button>
  );
  const common = { tone: 'danger' as const, phone };
  switch (problem.code) {
    case 'qty_changed':
      return (
        <Notice {...common} title={`${problem.productName} – změna se neuložila`}>
          Počet se mezitím změnil{problem.oldQty !== null && problem.newQty !== null ? ` z ${problem.oldQty} na ${pieces(problem.newQty)}` : ''}. Zkontrolujte, kolik jich je, a označte položku znovu.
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

/** DL08 / DM05: header, progress and two part cards as skeletons. */
export function DetailSkeleton() {
  return (
    <div className={styles.detail} role="status" aria-busy="true">
      <span className="visually-hidden">Načítám objednávku…</span>
      <div className={styles.header} aria-hidden="true">
        <Skel width={420} height={32} />
        <Skel width={320} height={20} />
      </div>
      <div className={styles.progress} aria-hidden="true">
        <Skel width={240} height={24} />
        <Skel height={8} shape="bar" />
      </div>
      {[3, 2].map((rows) => (
        <div key={rows} className={styles.card} aria-hidden="true">
          <div className={[styles.partHeader, styles.open].join(' ')}>
            <span className={styles.partTitle}>
              <Skel width={260} height={24} />
              <Skel width={200} height={16} />
            </span>
          </div>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className={styles.item}>
              <Skel width={32} height={32} shape="circle" />
              <span className={styles.itemText}>
                <Skel width={200} height={20} />
                <Skel width={120} height={16} />
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
