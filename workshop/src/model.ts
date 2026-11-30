// Pure view logic of the workshop app: optimistic overlay of queued ticks, progress, labels (tested in model.test.ts).
import { plural } from '@admin/lib/format';
import type { ItemStage, OrderDetail, OrderGroup, OrderItem, OrderPart, OrderRow, OrderStatus, Progress } from './api/types';
import type { Problem, QueuedEvent } from './sync/queue';

export type ViewItem = OrderItem & { queued: QueuedEvent | null; problem: Problem | null };
export type ViewPart = Omit<OrderPart, 'items'> & { items: ViewItem[]; queued: boolean };
export type ViewOrder = Omit<OrderDetail, 'parts' | 'unassigned'> & { parts: ViewPart[]; unassigned: ViewItem[]; queuedCount: number; problems: Problem[] };

export type BadgeTone = 'neutral' | 'wheat' | 'success' | 'info';
/** What the Dílna shows for an order (T-1133 §2): computed from its items, never tapped. */
export type OrderStage = 'waiting' | 'in_production' | 'ready' | 'picked_up' | 'cancelled';

export const ORDER_BADGE: Record<OrderStage, { label: string; tone: BadgeTone }> = {
  waiting: { label: 'Čeká', tone: 'neutral' },
  in_production: { label: 'Ve výrobě', tone: 'wheat' },
  ready: { label: 'Připravená', tone: 'success' },
  picked_up: { label: 'Vyzvednutá', tone: 'info' },
  cancelled: { label: 'Zrušená', tone: 'neutral' },
};

/** Čeká → Ve výrobě (≥ 1 item baked or packed) → Připravená (all packed); Vyzvednutá / Zrušená come from the shop. */
export function orderStage(server: OrderStatus | 'cancelled', progress: Progress): OrderStage {
  if (server === 'cancelled' || server === 'picked_up') return server;
  if (progress.done) return 'ready';
  return progress.items.baked > 0 ? 'in_production' : 'waiting';
}

export function groupOfStage(stage: OrderStage): OrderGroup {
  if (stage === 'in_production') return 'in_production';
  return stage === 'waiting' ? 'waiting' : 'done';
}

/** Vrátit goes one step back (the server reverts the latest step; this is the device's guess until it answers). */
export function stepBack(stage: ItemStage): ItemStage {
  return stage === 'packed' ? 'baked' : 'to_bake';
}

export type Bulk = { kind: 'baked' | 'packed'; count: number } | { kind: 'done' } | null;

/**
 * The one optional shortcut of a part (§2 Část): ≥ 2 K upečení → «Vše upečeno (N)»; none K upečení and ≥ 2 Upečeno →
 * «Vše zabaleno (N)»; all packed → done (Vrátit do výroby / Zobrazit); otherwise nothing. Rows with a conflict wait for «Označit znovu».
 */
export function bulkOf(items: ViewItem[]): Bulk {
  if (items.length === 0) return null;
  const open = items.filter((i) => !i.problem);
  const toBake = open.filter((i) => i.status === 'to_bake').length;
  const baked = open.filter((i) => i.status === 'baked').length;
  if (toBake >= 2) return { kind: 'baked', count: toBake };
  if (toBake === 0 && baked >= 2) return { kind: 'packed', count: baked };
  if (items.every((i) => i.status === 'packed' && !i.problem)) return { kind: 'done' };
  return null;
}

const NB = '\u00a0';

/** «60 ks» with a non-breaking space. */
export const pieces = (n: number) => `${n}${NB}ks`;

/** «3 z 6» with non-breaking spaces. */
export const ofTotal = (done: number, total: number) => `${done}${NB}z${NB}${total}`;

/** «Upečeno · Petra 9:20», «Zabaleno · čeká na odeslání», «K upečení». */
export function itemMeta(item: ViewItem): string {
  if (item.status === 'to_bake') return 'K upečení';
  const label = item.status === 'packed' ? 'Zabaleno' : 'Upečeno';
  if (item.queued) return `${label} · čeká na odeslání`;
  const who = [firstName(item.doneBy?.name), clock(item.doneAt)].filter(Boolean).join(' ');
  return who ? `${label} · ${who}` : label;
}

/** «3 z 6 položek zabaleno», «0 z 1 položky zabaleno». */
export function progressLine(p: Progress): string {
  return `${ofTotal(p.items.done, p.items.total)} ${p.items.total === 1 ? 'položky' : 'položek'} zabaleno`;
}

/** Toast after a bulk action: «Část 2: upečeno 3 položky (Petra)». */
export function bulkToast(label: string, to: 'baked' | 'packed', n: number, baker: string | null): string {
  const who = firstName(baker);
  return `${label}: ${to === 'baked' ? 'upečeno' : 'zabaleno'} ${n} ${itemsWord(n)}${who ? ` (${who})` : ''}`;
}

/** Part sub line: open «do 9:30 · peče Petra Malá · 1 z 3 zabaleno», done «Zabaleno v 7:52 · Jakub Mareš». */
export function partSub(part: { dueTime: string | null; baker: { name: string } | null; progress: Progress; items: ViewItem[] }): string {
  const p = part.progress;
  if (p.done) {
    const at = part.items.reduce((max, i) => (i.doneAt && i.doneAt > max ? i.doneAt : max), '');
    const by = part.items.find((i) => i.doneAt === at)?.doneBy?.name ?? null;
    return [at ? `Zabaleno v${NB}${clock(at)}` : 'Zabaleno', by].filter(Boolean).join(' · ');
  }
  return [part.dueTime ? `do ${shortTime(part.dueTime)}` : null, part.baker ? `peče ${part.baker.name}` : null, `${ofTotal(p.items.done, p.items.total)} zabaleno`].filter(Boolean).join(' · ');
}

export function groupOf(status: OrderStatus): OrderGroup {
  if (status === 'in_production') return 'in_production';
  return status === 'ready' || status === 'picked_up' ? 'done' : 'waiting';
}

/** Server formula (ProductionRepository::progress): «N z M hotovo» counts packed item rows. */
export function progressOf(items: { status: ItemStage; qty: number }[]): Progress {
  const p = { items: { done: 0, baked: 0, total: 0 }, pieces: { packed: 0, baked: 0, total: 0 } };
  for (const i of items) {
    p.items.total++;
    p.pieces.total += i.qty;
    if (i.status !== 'to_bake') {
      p.items.baked++;
      p.pieces.baked += i.qty;
    }
    if (i.status === 'packed') {
      p.items.done++;
      p.pieces.packed += i.qty;
    }
  }
  const total = p.items.total;
  return { ...p, percent: total === 0 ? 0 : Math.floor((100 * p.items.done) / total), done: total > 0 && p.items.done === total };
}

/** The status the device shows while its own ticks are still queued (the server decides the real one). */
export function shownStatus(server: OrderStatus, progress: Progress): OrderStatus {
  if (server === 'picked_up') return server;
  if (progress.done) return 'ready';
  if (progress.items.baked > 0) return 'in_production';
  return server === 'in_production' || server === 'ready' ? 'confirmed' : server;
}

/** Applies the queued events of this order to its items, in queue order, and marks open problems. */
export function overlayOrder(order: OrderDetail, queue: QueuedEvent[], problems: Problem[]): ViewOrder {
  const mine = queue.filter((e) => e.orderId === order.id);
  const myProblems = problems.filter((p) => p.orderId === order.id);
  const view = (item: OrderItem): ViewItem => {
    let shown: OrderItem = item;
    let queued: QueuedEvent | null = null;
    for (const e of mine) {
      const ref = e.kind === 'tick' ? (e.itemId === item.id ? e : null) : (e.items.find((i) => i.itemId === item.id) ?? null);
      if (!ref) continue;
      queued = e;
      shown = { ...shown, status: ref.to, doneBy: ref.to === 'to_bake' ? null : e.bakerName ? { id: e.bakerId, name: e.bakerName } : shown.doneBy, doneAt: ref.to === 'to_bake' ? null : e.clientTime };
    }
    const problem = myProblems.find((p) => p.itemId === item.id && p.code === 'qty_changed') ?? null;
    return { ...shown, queued, problem };
  };
  const parts = order.parts.map((p) => {
    const items = p.items.map(view);
    return { ...p, items, progress: progressOf(items), queued: items.some((i) => i.queued) };
  });
  const unassigned = order.unassigned.map(view);
  const all = [...parts.flatMap((p) => p.items), ...unassigned];
  const progress = progressOf(all);
  const status = mine.length > 0 ? shownStatus(order.status, progress) : order.status;
  return { ...order, parts, unassigned, progress, status, group: groupOf(status), queuedCount: mine.length, problems: myProblems };
}

/** A list row with the device's queued ticks (from the cached detail) or as the server sent it. */
export function overlayRow(row: OrderRow, detail: OrderDetail | undefined, queue: QueuedEvent[], problems: Problem[]): OrderRow & { queuedCount: number } {
  const queuedCount = queue.filter((e) => e.orderId === row.id).length;
  if (!detail || queuedCount === 0) return { ...row, queuedCount };
  const v = overlayOrder(detail, queue, problems);
  return { ...row, status: v.status, group: v.group, progress: v.progress, queuedCount };
}

export function allItems<T extends OrderItem>(order: { parts: { items: T[] }[]; unassigned: T[] }): T[] {
  return [...order.parts.flatMap((p) => p.items), ...order.unassigned];
}

/** Open parts first by due time (the server's order), done parts collapsed at the bottom (T04 §5). */
export function sortParts<P extends { progress: Progress }>(parts: P[]): P[] {
  return [...parts.filter((p) => !p.progress.done), ...parts.filter((p) => p.progress.done)];
}

const PRAGUE_TIME = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', hour: 'numeric', minute: '2-digit' });
/** «9:05» in Prague time. */
export function clock(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : PRAGUE_TIME.format(d);
}

/** «10:00» → «10:00», «09:00» → «9:00». */
export const shortTime = (t: string) => t.replace(/^0(\d)/, '$1');

export const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] ?? '';

export const itemsWord = (n: number) => plural(n, 'položka', 'položky', 'položek');

/** «Všech 6 položek je zabaleno.», «Všechny 4 položky jsou zabalené.», «Položka je zabalená.» */
export function allPacked(n: number): string {
  if (n === 1) return 'Položka je zabalená.';
  return n >= 2 && n <= 4 ? `Všechny ${n} položky jsou zabalené.` : `Všech ${n} položek je zabaleno.`;
}

/** «1 změna čeká», «2 změny čekají», «5 změn čeká». */
export function changesWaiting(n: number): string {
  return `${n} ${plural(n, 'změna', 'změny', 'změn')} ${n >= 2 && n <= 4 ? 'čekají' : 'čeká'}`;
}

/** «1 změna neuložena», «2 změny neuloženy», «5 změn neuloženo». */
export function changesUnsaved(n: number): string {
  return `${n} ${plural(n, 'změna neuložena', 'změny neuloženy', 'změn neuloženo')}`;
}

/** «Zbývají 4 pokusy», «Zbývá 1 pokus». */
export function attemptsLeft(n: number): string {
  return n === 1 ? 'Zbývá 1 pokus' : `Zbývají ${n} ${plural(n, 'pokus', 'pokusy', 'pokusů')}`;
}

/** «4:52» from seconds. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export type SyncView = { tone: 'success' | 'muted' | 'warning' | 'danger'; icon: 'check' | 'progress_activity' | 'cloud_off' | 'error'; text: string };

/** Top-bar sync status (T04 §7). */
export function syncView(s: { loading: boolean; hasData: boolean; loadFailed: boolean; online: boolean; failing: boolean; queued: number; problems: number; savedAt: string | null }): SyncView {
  if (s.loading && !s.hasData) return { tone: 'muted', icon: 'progress_activity', text: 'Načítám…' };
  if (!s.hasData && s.loadFailed) return { tone: 'danger', icon: 'error', text: 'Nepřipojeno' };
  const unsaved = s.problems + (s.failing ? s.queued : 0);
  if (unsaved > 0) return { tone: 'danger', icon: 'error', text: changesUnsaved(unsaved) };
  if (!s.online) return { tone: 'warning', icon: 'cloud_off', text: s.queued > 0 ? `Offline · ${changesWaiting(s.queued)}` : 'Offline' };
  if (s.queued > 0) return { tone: 'muted', icon: 'progress_activity', text: 'Ukládám…' };
  return { tone: 'success', icon: 'check', text: s.savedAt ? `Uloženo ${clock(s.savedAt)}` : 'Uloženo' };
}

/** Toast after a tick: neutral form «Croissant máslový: zabaleno (Petra)» (t1062 04 §6). */
export function tickToast(product: string, to: ItemStage, baker: string | null): string {
  const verb = to === 'packed' ? 'zabaleno' : to === 'baked' ? 'upečeno' : 'vráceno';
  const who = firstName(baker);
  return `${product}: ${verb}${who ? ` (${who})` : ''}`;
}

/** «pátek 27. 11.» / phone «pá 27. 11.». */
export function dayTitle(date: string, short = false): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const long = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'][wd] as string;
  const abbr = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'][wd] as string;
  return `${short ? abbr : long} ${d}. ${m}.`;
}

/** «dnes» / «zítra» / «včera» / «pátek 4. 12.». */
export function relativeDay(date: string, today: string): string {
  const diff = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (diff === 0) return 'dnes';
  if (diff === 1) return 'zítra';
  if (diff === -1) return 'včera';
  return dayTitle(date);
}
