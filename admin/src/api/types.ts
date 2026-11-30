// Response shapes of the Phase 1 admin API (api/docs/phase1-api.md).

export type ReservationStatus = 'new' | 'confirmed' | 'in_production' | 'ready' | 'picked_up' | 'cancelled';
/** Admin views: Nevyzvednutá is stored as cancelled + cancel_source no_show (phase5-api.md); a walk-in sale (picked_up, channel store) is «Prodáno». */
export type DisplayStatus = ReservationStatus | 'no_show' | 'sold';
/** Zdroj: web, phone (admin) or store (Prodej na prodejně, T-1104). */
export type Channel = 'web' | 'phone' | 'store';
/** «zapsala Marie D.»: short name + whether the verb is feminine. */
export type StaffLabel = { name: string; female: boolean };
export type ItemStage = 'to_bake' | 'baked' | 'packed';
export type Progress = { items: { done: number; baked: number; total: number }; pieces: { packed: number; baked: number; total: number }; percent: number; done: boolean };
export type OrderItem = { id: number; productId: number; name: string; qty: number; partId: number | null; status: ItemStage; version: number; doneBy: { id: number | null; name: string } | null; doneAt: string | null };
export type Baker = { id: number; name: string };
export type OrderPart = { id: number; name: string; dueTime: string | null; baker: Baker | null; items: OrderItem[]; progress: Progress };
export type OrderProduction = { large: boolean; split: boolean; parts: OrderPart[]; unassigned: OrderItem[]; progress: Progress };
export type CancelState = 'allowed' | 'deadline_passed' | 'disabled' | 'cancelled' | 'picked_up';

export type Window = { id: number; start: string; end: string };
export type DayWindow = Window & { capacity: number; used: number; free: number };

export type ReservationItem = { productId: number; name: string; unitPriceCzk: number; qty: number; lineTotalCzk: number };

export type Reservation = {
  id: number;
  number: number;
  status: ReservationStatus;
  channel: Channel;
  pickupDate: string;
  window: Window;
  /** A walk-in sale has no customer: id null, name «Prodej na prodejně». */
  customer: { id: number | null; name: string; email: string | null; phone: string | null };
  /** Walk-in sales: who recorded it. */
  createdBy?: StaffLabel | null;
  items: ReservationItem[];
  pieces: number;
  totalCzk: number;
  note: string | null;
  cancelUntil: string | null;
  cancelledAt: string | null;
  cancelSource: 'customer' | 'staff' | 'no_show' | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string | null;
  /** Phase 5: no_show for Nevyzvednutá, else = status. */
  displayStatus: DisplayStatus;
  large: boolean;
  /** List rows only. */
  progress?: Progress;
  /** List rows only: «části 1/3»; null = not split. */
  parts?: { total: number; done: number } | null;
  /** Phase 6: delivery orders keep their slot in `window` (window.id null). */
  fulfilment?: 'pickup' | 'delivery';
  /** List tag of a delivery order (null for pickup). */
  delivery?: DeliveryTag | null;
};

export type HistoryEntry = {
  id: number;
  from: ReservationStatus | null;
  to: ReservationStatus;
  action: string;
  actor: 'staff' | 'customer' | 'system';
  staffName: string | null;
  note: string | null;
  at: string;
};

export type ReservationDetail = Reservation & {
  history: HistoryEntry[];
  cancelState: CancelState;
  production: OrderProduction;
  /** D06 block; kept after «jen osobně» with status declined. */
  delivery?: DeliveryDetail | null;
};

export type ReservationList = {
  from: string;
  to: string;
  reservations: Reservation[];
  counts: Record<DisplayStatus, number> & { total: number };
  /** «Zdroj» filter counts (every status); missing on the customer list. */
  sources?: Record<Channel, number>;
  windows: DayWindow[] | null;
};

export type KnownCustomer = { id: number; name: string; email: string | null; phone: string | null; reservations: number; lastPickupDate: string | null };

export type CartLine = { productId: number; name?: string; requested: number; qty: number; remaining: number | null; issue: 'reduced' | 'sold_out' | 'not_baked' | 'unavailable' | null };
export type CartCheck = { lines: CartLine[]; items: { productId: number; qty: number }[]; pieces: number; totalCzk: number; changed: boolean };

export type Photo = { src: string; thumb?: string; width: number | null; height: number | null; sources: { avif?: string; webp?: string; jpg?: string } | []; alt?: string };
/** `archived` only in the admin product list (Produkty tabs): hidden on the website with its products. */
export type Category = { slug: string; name: string; archived?: boolean };

export type Product = {
  id: number;
  name: string;
  slug: string;
  category: Category;
  description: string | null;
  weightG: number | null;
  priceCzk: number;
  dailyLimit: number | null;
  visibleOnWeb: boolean;
  bakingDays: number[];
  bakesToday: boolean;
  photo: Photo | null;
  deletedAt: string | null;
  /** Stock of the requested day (default today); null for deleted products. */
  stock: { date: string; baked: boolean; limit: number | null; reserved: number; remaining: number | null; override: boolean } | null;
};

export type ProductList = { date: string; products: Product[]; categories: (Category & { count: number })[]; total: number };

export type OfferProduct = {
  id: number;
  name: string;
  category: Category;
  priceCzk: number;
  remaining: number | null;
  availability: 'available' | 'last' | 'sold_out' | 'not_baked';
};

export type ProductionItem = { id: number; qty: number; status: ItemStage; version: number; part: { id: number; name: string } | null };
export type ProductionOrder = {
  reservationId: number;
  number: number;
  customerName: string;
  status: ReservationStatus;
  channel: Channel;
  window: { start: string; end: string };
  large: boolean;
  qty: number;
  baked: number;
  packed: number;
  items: ProductionItem[];
};
export type ProductionRow = {
  productId: number;
  name: string;
  category: Category;
  /** All active orders = large + regular. */
  reserved: number;
  /** Reservations by source (web + phone = reserved). */
  web: number;
  phone: number;
  large: number;
  regular: number;
  estimate: number;
  /** sales = average of real walk-in sales of the last same weekdays (T-1104). */
  estimateSource: 'manual' | 'sales' | 'average' | 'none';
  average: number | null;
  /** Walk-in pieces sold on each of `storeDays` (newest first). */
  storeHistory: { date: string; qty: number }[];
  /** Walk-in pieces sold on this day so far (not part of `reserved`). */
  storeSold: number;
  estimateBaked: boolean;
  total: number;
  /** Daily limit (null = no limit) and limit − total. */
  limit: number | null;
  limitFree: number | null;
  /** Order pieces Upečeno or Zabaleno / Zabaleno (the estimate is not in these). */
  baked: number;
  packed: number;
  orders: ProductionOrder[];
};
export type Production = {
  date: string;
  products: ProductionRow[];
  totals: { reserved: number; web: number; phone: number; large: number; estimate: number; total: number; baked: number; packed: number; estimateBaked: number; storeSold: number; orders: number };
  averageWeeks: number;
  /** Same weekdays with walk-in sales the store estimate averages over, newest first. */
  storeDays: string[];
};

/** Prodej na prodejně (GET /admin/store-sales). */
export type StoreProduct = { id: number; name: string; priceCzk: number; category: Category; limit: number | null; used: number; remaining: number | null };
export type StoreSale = {
  id: number;
  number: number;
  date: string;
  time: string;
  status: 'sold' | 'cancelled';
  items: ReservationItem[];
  pieces: number;
  totalCzk: number;
  /** product id → pieces «Prodat nad limit» added to the day's limit. */
  limitRaised: Record<string, number>;
  createdBy: StaffLabel | null;
};
export type StoreDaySummary = { count: number; totalCzk: number; recent: StoreSale[] };
export type StoreOverview = { date: string; products: StoreProduct[]; categories: Category[]; today: StoreDaySummary; serverTime: string };

export type LargeOrder = OrderProduction & {
  id: number;
  number: number;
  customerName: string;
  channel: 'web' | 'phone';
  fulfilment: 'pickup' | 'delivery';
  window: { start: string; end: string };
  status: ReservationStatus;
  pieces: number;
  totalCzk: number;
  note: string | null;
};
export type LargeOrders = { date: string; threshold: { minQty: number; minTotalCzk: number }; orders: LargeOrder[]; counts: { total: number; split: number; notSplit: number; ready: number } };

/** POST /admin/items/{id}/status and part actions: 409 qty_changed / order_closed, 404 item_removed carry the current state. */
export type ItemResult = { item: OrderItem | null; order: { id: number; status: ReservationStatus; progress: Progress } };

export type DeadlineRule = { daysBefore: number; time: string };
export type PickupSettings = {
  openingHours: { weekday: number; open: string; close: string }[];
  windows: { id?: number; weekday: number; start: string; end: string; capacity: number }[];
  rules: {
    cutoffTime: string;
    cutoffDaysBefore: number;
    daysAhead: number;
    selfCancelEnabled: boolean;
    selfCancel: DeadlineRule;
    largeSelfCancel: DeadlineRule;
    largeOrder: { minQty: number; minTotalCzk: number };
  };
};
export type ClosedDay = { date: string; note: string | null; reservations?: number };

// Phase 6 delivery (api/docs/phase6-api.md).
export type DeliveryStage = 'pending' | 'accepted' | 'on_the_way' | 'delivered' | 'declined';
export type DeliveryTag = { status: 'pending' | 'accepted' | 'declined'; stage: DeliveryStage; slot: { start: string; end: string }; feeCzk: number };
export type DeliveryAddress = { street: string; city: string; postcode: string };
export type StaffRef = { id: number; name: string | null } | null;
export type DeliveryDetail = DeliveryTag & {
  address: DeliveryAddress;
  note: string | null;
  payableCzk: number;
  replyBy: string | null;
  eta: { from: string | null; to: string | null } | null;
  deliveredAt: string | null;
  distanceKm: number | null;
  decidedBy: StaffRef;
  decidedAt: string | null;
  declineReason: string | null;
  dispatchedAt: string | null;
  dispatchedBy: StaffRef;
  deliveredBy: StaffRef;
  windowMinutes: number;
  actions: { accept: boolean; decline: boolean; dispatch: boolean; delivered: boolean };
};
export type DeliveryRulesValues = {
  enabled: boolean;
  minOrderCzk: number;
  feeCzk: number;
  freeFromCzk: number | null;
  orderDeadline: DeadlineRule;
  windowMinutes: number;
  replyWithinHours: number;
  cancelDeadline: DeadlineRule;
  paused: boolean;
  pausedUntil: string | null;
  pausedMessage: string;
};
export type DeliverySlot = { id?: number; weekday: number; start: string; end: string; capacity: number };
/** «Kam vozíme» row (T-1176): PSČ (5 digits) + Obec. */
export type DeliveryZone = { id?: number; postcode: string; city: string };
export type DeliveryWeek = { from: string; to: string; requests: number; accepted: number; declined: number; pending: number; topDeclineReason: string | null };
export type DeliverySettings = {
  settings: DeliveryRulesValues;
  pausedActive: boolean;
  resumesOn: string | null;
  slots: DeliverySlot[];
  zones: DeliveryZone[];
  pendingRequests: number;
  week?: DeliveryWeek;
  options: { minOrderCzk: { min: number; max: number }; feeCzk: { min: number; max: number }; windowMinutes: { min: number; max: number }; replyWithinHours: { min: number; max: number }; pausedMessageMax: number };
  savedAt: string | null;
};
export type DeliveryRequestRow = DeliveryTag & {
  reservationId: number;
  number: number;
  customerName: string;
  date: string;
  totalCzk: number;
  payableCzk: number;
  address: DeliveryAddress;
  distanceKm: number | null;
  createdAt: string;
  replyBy: string | null;
  overdue: boolean;
};
