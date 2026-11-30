// Shapes of the public Phase 1 API (api/docs/phase1-api.md). Dates YYYY-MM-DD, moments ISO with the Prague offset.

export type Shop = { shopName: string; address: string; phone: string; phoneHref: string; webUrl: string };

export type Settings = {
  shop: Shop;
  openingHours: { weekday: number; open: string; close: string }[];
  ordering: { cutoffTime: string; cutoffDaysBefore: number; daysAhead: number };
  selfCancel: {
    enabled: boolean;
    rule: { daysBefore: number; time: string };
    largeRule: { daysBefore: number; time: string };
    largeOrder: { minQty: number; minTotalCzk: number };
  };
  now: string;
  /** Phase 6 delivery rules (no `area`); older API answers have none. */
  delivery?: DeliveryRules;
};

// Phase 6 delivery requests (api/docs/phase6-api.md).

export type DeliveryRules = {
  enabled: boolean;
  /** On and not paused today. */
  available: boolean;
  minOrderCzk: number;
  feeCzk: number;
  freeFromCzk: number | null;
  /** Rows of «Kam vozíme» (T-1176); 0 = nowhere, the site treats delivery as off. Older API answers have none. */
  areaCount?: number;
  orderDeadline: { daysBefore: number; time: string };
  windowMinutes: number;
  replyWithinHours: number;
  cancelDeadline: { daysBefore: number; time: string };
  paused: { active: boolean; until: string | null; resumesOn: string | null; message: string | null };
};

export type DeliveryAddress = { street: string; city: string; postcode: string };

/** A «Kam vozíme» row: the cart's «Oblast doručení» option (postcode = 5 digits). */
export type DeliveryArea = { id: number; postcode: string; city: string };

/** GET /public/delivery: the rules + the area list sorted by town, then PSČ. */
export type PublicDelivery = DeliveryRules & { area: DeliveryArea[] };

export type DeliverySlot = { id: number; start: string; end: string; capacity: number; free: number; state: 'free' | 'full' };

export type DeliverySlotsReason = 'disabled' | 'paused' | 'out_of_range' | 'closed' | 'deadline_passed' | 'no_slots' | 'full';

/** GET /public/delivery-days: can a delivery be requested for the day (admin slots, deadline, pause, capacity)? */
export type DeliveryDay = { date: string; available: boolean; reason: DeliverySlotsReason | null };

export type DeliverySlotsResponse = { date: string; available: boolean; reason: DeliverySlotsReason | null; orderDeadline: string; slots: DeliverySlot[] };

export type DeliveryStage = 'pending' | 'accepted' | 'on_the_way' | 'delivered' | 'declined';

/** Customer view of a delivery request (W-M17, profile, guest page). */
export type ReservationDelivery = {
  status: 'pending' | 'accepted' | 'declined';
  stage: DeliveryStage;
  slot: { start: string; end: string };
  feeCzk: number;
  address: DeliveryAddress;
  note: string | null;
  payableCzk: number;
  replyBy: string | null;
  eta: { from: string | null; to: string | null } | null;
  deliveredAt: string | null;
};

export type Day = {
  date: string;
  weekday: number;
  open: boolean;
  closedReason: string | null;
  note: string | null;
  bookable: boolean;
  soldOut: boolean;
  /** Nothing left to sell (pickup windows aside); older API answers have none. */
  stockOut?: boolean;
  orderDeadline: string;
  cancelUntil: string | null;
};

export type DaysResponse = { days: Day[]; firstBookable: string | null };

/** Web address of a category; the owner adds and renames categories in the admin (T-1193), so any string. */
export type CategorySlug = string;

/** API photo: `thumb` = smallest width, WebP when it exists, else JPEG (≤ 160 px for lists, cart, profile), `alt` = the owner's description ('' = none). */
export type Photo = { src: string; thumb?: string; width: number | null; height: number | null; sources: Record<string, string> | []; alt?: string };

export type Availability = 'available' | 'last' | 'sold_out' | 'not_baked';

export type Product = {
  id: number;
  name: string;
  slug: string;
  category: { slug: CategorySlug; name: string };
  description: string | null;
  weightG: number | null;
  priceCzk: number;
  photo: Photo | null;
  bakingDays: number[];
  remaining: number | null;
  availability: Availability;
};

export type ProductsResponse = { date: string; bookable: boolean; products: Product[] };

export type PickupWindow = { id: number; start: string; end: string; capacity: number; used: number; free: number; state: 'free' | 'full' };

export type WindowsResponse = { date: string; bookable: boolean; windows: PickupWindow[]; allFull: boolean; nextFreeDay: string | null };

export type CartItem = { productId: number; qty: number };

export type CartIssue = 'reduced' | 'sold_out' | 'not_baked' | 'unavailable';

export type CartLineCheck = {
  productId: number;
  name: string;
  unitPriceCzk: number;
  requested: number;
  qty: number;
  remaining: number | null;
  issue: CartIssue | null;
  lineTotalCzk: number;
};

export type CartCheck = {
  lines: CartLineCheck[];
  items: CartItem[];
  pieces: number;
  totalCzk: number;
  changed: boolean;
  window: (PickupWindow & { free: number }) | null;
  windowFull: boolean;
};

export type CartValidateResponse = {
  date: string;
  bookable: boolean;
  cart: CartCheck;
  large: boolean;
  cancelUntil: string | null;
  selfCancelEnabled: boolean;
};

export type CancelState = 'allowed' | 'deadline_passed' | 'disabled' | 'cancelled' | 'picked_up';

export type ReservationStatus = 'new' | 'confirmed' | 'picked_up' | 'cancelled';

/** Phase 5: baking progress of an order that is still «confirmed» for the customer (null otherwise). */
export type ReservationStage = 'in_production' | 'ready';

export type Reservation = {
  number: number;
  status: ReservationStatus;
  /** Older API answers have no stage; treat it as null. */
  stage?: ReservationStage | null;
  pickupDate: string;
  window: { start: string; end: string };
  items: { productId: number; name: string; qty: number; unitPriceCzk: number; lineTotalCzk: number }[];
  pieces: number;
  totalCzk: number;
  customer: { name: string };
  note: string | null;
  cancelUntil: string | null;
  cancelState: CancelState;
  cancelledAt: string | null;
  createdAt: string;
  cancelSource: 'customer' | 'staff' | 'no_show' | null;
  token: string | null;
  orderUrl: string | null;
  cancelUrl: string | null;
  icsUrl: string | null;
  /** Phase 6: «delivery» while delivery is asked for or arranged; «jen osobně» turns the order back into pickup. */
  fulfilment?: 'pickup' | 'delivery';
  /** The delivery request (kept after «jen osobně» with stage declined); null/absent for plain pickup. */
  delivery?: ReservationDelivery | null;
};

export type ReservationResponse = { reservation: Reservation; shop?: Shop };

// Phase 2 catalogue (api/docs/phase2-api.md).

export type CatalogProduct = Product & { featured: boolean };

export type Category = {
  id: number;
  slug: CategorySlug;
  name: string;
  title: string | null;
  lead: string | null;
  facts: string[];
  tips: string[];
  photo: Photo | null;
  /** Separate 4:5 tile photo (Domů «Co pečeme»); null = the tile uses `photo`. */
  tilePhoto?: Photo | null;
  productCount: number;
};

export type ShopStatus = {
  open: boolean;
  closesAt: string | null;
  nextOpen: { date: string; weekday: number; time: string } | null;
};

export type HomeResponse = {
  shop: Shop;
  status: ShopStatus;
  categories: Category[];
  inStoreAlso: string[];
  date: string;
  bookable: boolean;
  featured: CatalogProduct[];
};

export type CategoriesResponse = { categories: Category[] };

export type CategoryProduct = CatalogProduct & { nextAvailable: string | null };

export type CategoryResponse = {
  category: Category;
  date: string;
  bookable: boolean;
  products: CategoryProduct[];
  empty: boolean;
  others: Category[];
  offerCount: number;
};

export type DayAvailability = Availability | 'unavailable';

export type ProductDay = { date: string; weekday: number; bookable: boolean; availability: DayAvailability; remaining: number | null };

export type ProductDetailResponse = {
  product: CatalogProduct & { allergens: { code: number; name: string }[] | null; photos: Photo[] };
  category: { slug: CategorySlug; name: string };
  requestedDate: string;
  selectedDate: string;
  movedToNextFreeDay: boolean;
  days: ProductDay[];
  related: CatalogProduct[];
};

export type SearchResponse = {
  q: string;
  date: string;
  bookable: boolean;
  tooShort: boolean;
  results: CatalogProduct[];
  total: number;
  alternatives: CatalogProduct[];
};

// Phase 3 customer accounts (api/docs/phase3-api.md).

export type Address = { street: string; city: string; postcode: string; note: string | null };

export type Customer = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  emailVerified: boolean;
  address: Address | null;
  createdAt: string;
  lastLoginAt: string | null;
};

export type AuthResponse = { customer: Customer; expiresAt: string };

export type MyReservation = Reservation & {
  channel: 'web' | 'phone';
  editState: CancelState;
  editUntil: string | null;
};

export type MyReservationsResponse = {
  reservations: MyReservation[];
  paging: { page: number; perPage: number; total: number; hasMore: boolean } | null;
  /** productId → small photo (empty list when none). */
  photos: Record<string, string> | [];
};

export type ReorderResponse = CartValidateResponse & { fromNumber: number };

export type EditCheckResponse = CartValidateResponse & Pick<WindowsResponse, 'windows' | 'allFull' | 'nextFreeDay'>;

export type FavouritesResponse = { date: string; products: Product[] };
