// Shapes of the workshop API (api/docs/phase5-api.md › Workshop app). Item/part/progress come from the admin types.
import type { ItemStage, OrderItem, OrderPart, Progress } from '@admin/api/types';

export type { ItemStage, OrderItem, OrderPart, Progress };

export type OrderStatus = 'new' | 'confirmed' | 'in_production' | 'ready' | 'picked_up';
export type OrderGroup = 'in_production' | 'waiting' | 'done';

export type Baker = { id: number; name: string; source: 'user' | 'name'; staffUserId: number | null };

export type OrderRow = {
  id: number;
  number: number;
  pickupDate: string;
  customerName: string;
  fulfilment: 'pickup' | 'delivery';
  window: { start: string; end: string };
  status: OrderStatus;
  pieces: number;
  hasNote: boolean;
  large: boolean;
  progress: Progress;
  group: OrderGroup;
  /** Phase 6: stage + slot of a delivery order (no address on the shared device). */
  delivery?: { status: 'pending' | 'accepted' | 'declined'; stage: 'pending' | 'accepted' | 'on_the_way' | 'delivered' | 'declined'; slot: { start: string; end: string }; feeCzk: number } | null;
};

export type OrdersDay = {
  date: string;
  filter: string;
  orders: OrderRow[];
  counts: Record<'all' | OrderGroup, number>;
  serverTime: string;
};

export type OrderDetail = OrderRow & {
  note: string | null;
  parts: OrderPart[];
  unassigned: OrderItem[];
  nextOrderId: number | null;
  serverTime: string;
};

export type PinState = { set: boolean; lockedUntil: string | null; retryAfterSeconds: number | null };
export type SessionState = { device: { id: number; name: string } | null; pin: PinState; csrfToken?: string };
export type SignIn = { device: { id: number; name: string }; bakers: Baker[]; csrfToken: string; expiresAt: string };

export type TickAction = 'baked' | 'packed' | 'undo';
export type TickEvent = { clientEventId: string; itemId: number; action: TickAction; expectedVersion: number; bakerId?: number; clientTime?: string };
export type ConflictCode = 'qty_changed' | 'item_removed' | 'order_closed';
export type TickResult = {
  clientEventId: string;
  itemId: number;
  result: 'ok' | 'conflict' | 'invalid';
  code: string | null;
  message: string | null;
  replayed: boolean;
  item: OrderItem | null;
  order: { id: number; status: OrderStatus | 'cancelled'; progress: Progress } | null;
};
export type PartResponse = { part: { id: number; items: OrderItem[]; progress: Progress }; results: TickResult[] };
