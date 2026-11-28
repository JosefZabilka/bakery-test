// Response shapes of the Phase 1 admin API (api/docs/phase1-api.md).

export type ReservationStatus = 'new' | 'confirmed' | 'picked_up' | 'cancelled';
export type CancelState = 'allowed' | 'deadline_passed' | 'disabled' | 'cancelled' | 'picked_up';

export type Window = { id: number; start: string; end: string };
export type DayWindow = Window & { capacity: number; used: number; free: number };

export type ReservationItem = { productId: number; name: string; unitPriceCzk: number; qty: number; lineTotalCzk: number };

export type Reservation = {
  id: number;
  number: number;
  status: ReservationStatus;
  channel: 'web' | 'phone';
  pickupDate: string;
  window: Window;
  customer: { id: number; name: string; email: string | null; phone: string | null };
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

export type ReservationDetail = Reservation & { history: HistoryEntry[]; cancelState: CancelState };

export type ReservationList = {
  from: string;
  to: string;
  reservations: Reservation[];
  counts: { new: number; confirmed: number; picked_up: number; cancelled: number; total: number };
  windows: DayWindow[] | null;
};

export type KnownCustomer = { id: number; name: string; email: string | null; phone: string | null; reservations: number; lastPickupDate: string | null };

export type CartLine = { productId: number; name?: string; requested: number; qty: number; remaining: number | null; issue: 'reduced' | 'sold_out' | 'not_baked' | 'unavailable' | null };
export type CartCheck = { lines: CartLine[]; items: { productId: number; qty: number }[]; pieces: number; totalCzk: number; changed: boolean };

export type Photo = { src: string; width: number | null; height: number | null; sources: { avif?: string; webp?: string; jpg?: string } | [] };
export type Category = { slug: string; name: string };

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

export type ProductionOrder = { reservationId: number; number: number; customerName: string; status: ReservationStatus; channel: 'web' | 'phone'; window: { start: string; end: string }; qty: number };
export type ProductionRow = { productId: number; name: string; category: Category; reserved: number; estimate: number; total: number; orders: ProductionOrder[] };
export type Production = { date: string; products: ProductionRow[]; totals: { reserved: number; estimate: number; total: number; orders: number } };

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
