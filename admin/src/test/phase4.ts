// Fixtures for the phase 4 screens, shaped like the real API answers (outputs/t1051/smoke-out).
import type { CustomerDetail, CustomerList, CustomerOrders, CustomerRow } from '../features/customers/api';
import type { EmailTemplatesResponse } from '../features/emails/api';
import type { ExportJob } from '../features/exports/useExportJob';
import type { EmailLog, Message } from '../features/messages/api';
import type { StatsHeatmap, StatsLarge, StatsSeries, StatsSummary, StatsTop } from '../features/stats/api';
import type { SystemStatus } from '../features/system/api';
import type { RolesResponse, TeamUser, UsersResponse, WorkshopResponse } from '../features/team/api';
import { owner } from './render';

export const ALL_PERMISSIONS = [
  'reservations.view', 'reservations.manage', 'production.view', 'production.manage', 'products.manage', 'pickup.manage', 'delivery.manage',
  'messages.view', 'users.manage', 'web.manage', 'settings.manage', 'system.view', 'workshop.use', 'customers.view', 'customers.manage',
  'customers.gdpr', 'stats.view', 'stats.export',
];
const ROLE_PERMISSIONS: Record<string, string[]> = {
  majitel: ALL_PERMISSIONS,
  vedouci: ALL_PERMISSIONS.filter((p) => !['users.manage', 'web.manage', 'system.view', 'workshop.use'].includes(p)),
  prodavac: ['reservations.view', 'reservations.manage', 'production.view', 'messages.view'],
  pekar: ['reservations.view', 'production.view', 'production.manage'],
};
const ROLE_NAMES: Record<string, string> = { majitel: 'Majitel', vedouci: 'Vedoucí prodejny', prodavac: 'Prodavač', pekar: 'Pekař' };

/** GET /admin/auth/me for a role. */
export const meAs = (role: keyof typeof ROLE_PERMISSIONS) => ({
  'GET /admin/auth/me': { status: 200, body: { user: { ...owner, role: { slug: role, name: ROLE_NAMES[role] }, permissions: ROLE_PERMISSIONS[role] }, csrfToken: 'test-csrf' } },
});

export const teamUser = (over: Partial<TeamUser> = {}): TeamUser => ({
  id: 2,
  name: 'Petra Malá',
  email: 'petra@pekarnaulipy.cz',
  role: { slug: 'prodavac', name: 'Prodavač' },
  status: 'active',
  lastLoginAt: '2026-11-27T08:10:00+01:00',
  blockedAt: null,
  createdAt: '2026-11-01T10:00:00+01:00',
  invitation: null,
  isSelf: false,
  ...over,
});

export const users = (list: TeamUser[]): UsersResponse => ({
  users: list,
  counts: { active: list.filter((u) => u.status === 'active').length, invited: list.filter((u) => u.status === 'invited').length, blocked: list.filter((u) => u.status === 'blocked').length },
  workshop: { name: 'Dílna', pinSet: true, pinChangedAt: '2026-11-20T07:00:00+01:00', pinChangedBy: 'Jana Lipová', locked: false },
});

export const roles: RolesResponse = {
  roles: [
    { slug: 'majitel', name: 'Majitel', locked: true, invitable: true, members: 1, permissions: ROLE_PERMISSIONS.majitel ?? [] },
    { slug: 'vedouci', name: 'Vedoucí prodejny', locked: false, invitable: true, members: 0, permissions: ROLE_PERMISSIONS.vedouci ?? [] },
    { slug: 'prodavac', name: 'Prodavač', locked: false, invitable: true, members: 1, permissions: ROLE_PERMISSIONS.prodavac ?? [] },
    { slug: 'pekar', name: 'Pekař', locked: false, invitable: true, members: 0, permissions: ROLE_PERMISSIONS.pekar ?? [] },
    { slug: 'dilna', name: 'Dílna (tablet)', locked: false, invitable: false, members: 0, permissions: ['workshop.use'] },
  ],
  permissions: [
    { key: 'reservations.view', label: 'Vidí rezervace' },
    { key: 'reservations.manage', label: 'Zapisuje, upravuje a ruší rezervace' },
    { key: 'users.manage', label: 'Spravuje uživatele, role a dílnu' },
    { key: 'customers.view', label: 'Vidí zákazníky' },
    { key: 'workshop.use', label: 'Jen aplikace pro dílnu' },
  ],
};

export const workshop: WorkshopResponse = {
  device: { name: 'Dílna', pinSet: true, pinChangedAt: '2026-11-20T07:00:00+01:00', pinChangedBy: 'Jana Lipová', locked: false },
  bakers: [
    { id: null, name: 'Tomáš Pekař', source: 'user', staffUserId: 4 },
    { id: 1, name: 'Honza', source: 'name', staffUserId: null },
  ],
};

export const templates = (over: Partial<EmailTemplatesResponse> = {}): EmailTemplatesResponse => ({
  templates: [
    { key: 'E01', name: 'Vítejte – ověření e-mailu', trigger: 'Po registraci zákazníka', mandatory: true, enabled: true, lastSentAt: '2026-11-28T15:35:07+01:00' },
    { key: 'E02', name: 'Rezervace přijata', trigger: 'Po odeslání rezervace', mandatory: true, enabled: true, lastSentAt: '2026-11-28T15:35:07+01:00' },
    { key: 'E03', name: 'Rezervace potvrzena', trigger: 'Když prodejna potvrdí rezervaci', mandatory: false, enabled: true, lastSentAt: null },
    { key: 'E08', name: 'Děkujeme', trigger: 'Po vydání objednávky', mandatory: false, enabled: true, lastSentAt: '2026-11-28T15:35:07+01:00' },
  ],
  allOptionalOff: false,
  sending: { mode: 'simulation', connected: true },
  ...over,
});

export const message = (over: Partial<Message> = {}): Message => ({
  id: 132,
  template: 'E02',
  templateName: 'Rezervace přijata',
  to: { email: 'jana@example.cz', name: 'Jana Nováková' },
  subject: 'Rezervace 2405 přijata',
  status: 'sent',
  attempts: 1,
  error: null,
  createdAt: '2026-11-28T15:35:07+01:00',
  sentAt: '2026-11-28T15:35:08+01:00',
  nextAttemptAt: null,
  ...over,
});

export const emailLog = (messages: Message[], over: Partial<EmailLog> = {}): EmailLog => ({
  messages,
  counts: { queued: 0, sent: messages.length, simulated: 0, failed: 0, cancelled: 0, total: messages.length },
  total: messages.length,
  page: 1,
  perPage: 25,
  hasMore: false,
  sending: { mode: 'smtp' },
  ...over,
});

export const systemStatus = (over: Partial<SystemStatus> = {}): SystemStatus => ({
  checkedAt: '2026-11-28T16:10:41+01:00',
  api: { state: 'ok', php: '8.3.12' },
  database: { state: 'ok', version: '8.4.13' },
  mail: { state: 'ok', mode: 'simulation', queued: 0, overdue: 0, failedLast24h: 0, lastSentAt: '2026-11-28T15:35:07+01:00', lastAttemptAt: '2026-11-28T15:35:07+01:00' },
  exports: { state: 'ok', queued: 0, lastFinishedAt: null },
  web: { lastReservation: { number: 2703, createdAt: '2026-11-25T17:01:00+01:00' } },
  ...over,
});

export const customerRow = (over: Partial<CustomerRow> = {}): CustomerRow => ({
  id: 32,
  name: 'Jana Dvořáková',
  initials: 'JD',
  email: 'jana.dvorakova@example.cz',
  phone: '+420601234567',
  orders: 22,
  spentCzk: 12088,
  lastOrderAt: '2026-11-20T10:55:00+01:00',
  registeredAt: '2026-09-19T10:30:00+02:00',
  state: 'active',
  ...over,
});

export const customerList = (rows: CustomerRow[], over: Partial<CustomerList> = {}): CustomerList => ({
  customers: rows,
  counts: { all: rows.length, active: rows.filter((r) => r.state === 'active').length, blocked: rows.filter((r) => r.state === 'blocked').length, anonymised: rows.filter((r) => r.state === 'anonymised').length },
  total: rows.length,
  page: 1,
  perPage: 10,
  hasMore: false,
  ...over,
});

export const customerDetail = (over: Partial<CustomerDetail> = {}): CustomerDetail => ({
  id: 32,
  number: 32,
  name: 'Jana Dvořáková',
  initials: 'JD',
  email: 'jana.dvorakova@example.cz',
  phone: '+420601234567',
  address: { street: 'Lipová 3', city: 'Praha', postcode: '11000', note: null },
  state: 'active',
  account: { createdAt: '2026-09-19T10:30:00+02:00', lastLoginAt: '2026-11-27T18:30:00+01:00', emailVerified: true, blockedAt: null, blockedBy: null },
  anonymisedAt: null,
  customerSince: '2026-09-09T10:00:00+02:00',
  staffNote: 'Chodí v pátek ráno, chleba nakrájet.',
  metrics: { orders: 22, cancelled: 1, spentCzk: 12088, averageCzk: 549, lastOrder: { id: 282, number: 2682, createdAt: '2026-11-20T10:55:00+01:00', pickupDate: '2026-11-21', status: 'picked_up' } },
  canDelete: false,
  ...over,
});

export const customerOrders = (over: Partial<CustomerOrders> = {}): CustomerOrders => ({
  orders: [
    { id: 284, number: 2684, pickupDate: '2026-11-21', window: { start: '09:00', end: '11:00' }, channel: 'web', fulfilment: 'pickup', itemsSummary: '1 × Špaldový chléb, 4 × Kaiserka', pieces: 5, totalCzk: 264, status: 'picked_up', createdAt: '2026-11-19T12:51:00+01:00' },
  ],
  total: 1,
  page: 1,
  perPage: 10,
  hasMore: false,
  ...over,
});

export const job = (over: Partial<ExportJob> = {}): ExportJob => ({
  id: 7,
  type: 'customer_gdpr',
  format: 'zip',
  status: 'queued',
  progress: 0,
  fileName: 'zakaznik-32-osobni-udaje-2026-11-28.zip',
  fileSize: null,
  error: null,
  createdAt: '2026-11-28T16:10:42+01:00',
  finishedAt: null,
  expiresAt: null,
  downloadUrl: null,
  ...over,
});

const kpi = (value: number, previous: number) => ({ value, previous, deltaPct: previous ? Math.round(((value - previous) / previous) * 1000) / 10 : null });

export const statsSummary = (over: Partial<StatsSummary> = {}): StatsSummary => ({
  range: { from: '2026-10-30', to: '2026-11-28', days: 30 },
  previousRange: { from: '2026-09-30', to: '2026-10-29' },
  kpis: { orders: kpi(105, 88), revenueCzk: kpi(39412, 35814), averageCzk: kpi(375, 407), pieces: kpi(609, 596), cancelled: { ...kpi(7, 9), ratePct: 6.3 }, largeOrders: kpi(2, 4) },
  fulfilment: { pickup: { orders: 105, sharePct: 100, revenueCzk: 39412, averageCzk: 375 }, delivery: { orders: 0, sharePct: 0, revenueCzk: 0, averageCzk: 0 } },
  cancellations: { count: 7, ratePct: 6.3, lostRevenueCzk: 2406, byReason: { customer: 5, staff: 2, no_show: 0 } },
  largeOrderThreshold: { minQty: 20, minTotalCzk: 1500 },
  empty: false,
  deliveryEnabled: false,
  categories: [
    { id: 1, slug: 'chleb', name: 'Chléb' },
    { id: 2, slug: 'pecivo', name: 'Pečivo' },
  ],
  ...over,
});

export const statsSeries: StatsSeries = {
  granularity: 'day',
  points: [
    { start: '2026-11-26', end: '2026-11-26', revenueCzk: 1890, orders: 6, closed: false },
    { start: '2026-11-27', end: '2026-11-27', revenueCzk: 2410, orders: 8, closed: false },
    { start: '2026-11-28', end: '2026-11-28', revenueCzk: 0, orders: 0, closed: true },
  ],
};

export const statsTop: StatsTop = {
  by: 'revenue',
  products: [
    { productId: 13, name: 'Vánočka s rozinkami', category: 'Vánočka', qty: 59, revenueCzk: 7611, sharePct: 19.3 },
    { productId: 3, name: 'Chléb se semínky', category: 'Chléb', qty: 53, revenueCzk: 5035, sharePct: 12.8 },
  ],
  totalQty: 609,
  totalRevenueCzk: 39412,
};

export const statsHeatmap: StatsHeatmap = {
  windows: ['07:00–09:00', '09:00–11:00'],
  rows: [
    { weekday: 2, cells: [{ window: '07:00–09:00', orders: 4 }, { window: '09:00–11:00', orders: 12 }] },
    { weekday: 6, cells: [{ window: '07:00–09:00', orders: 0 }, { window: '09:00–11:00', orders: 7 }] },
  ],
  max: 12,
};

export const statsLarge: StatsLarge = {
  orders: [{ id: 232, number: 2632, customerName: 'Eva Horáková', pickupDate: '2026-11-11', fulfilment: 'pickup', pieces: 51, totalCzk: 5101, status: 'picked_up' }],
  total: 1,
  page: 1,
  perPage: 10,
  hasMore: false,
};
