import type { IconName } from '../ui/icons';

export type NavEntry = { to: string; icon: IconName; label: string; permission: string; section: 'PROVOZ' | 'NASTAVENÍ' };

/**
 * Sidebar (T-960 order). Each item needs the permission its endpoints check on the server;
 * hiding an item is only convenience, the API answers 403 anyway.
 */
export const NAV: NavEntry[] = [
  { section: 'PROVOZ', to: '/rezervace', icon: 'receipt_long', label: 'Rezervace', permission: 'reservations.view' },
  // Prodej na prodejně (T-1104): walk-in sales, for everyone who writes reservations.
  { section: 'PROVOZ', to: '/prodej', icon: 'shopping_cart', label: 'Prodej na prodejně', permission: 'reservations.manage' },
  { section: 'PROVOZ', to: '/vyroba', icon: 'bakery_dining', label: 'Výroba', permission: 'production.view' },
  { section: 'PROVOZ', to: '/produkty', icon: 'inventory_2', label: 'Produkty', permission: 'products.manage' },
  { section: 'PROVOZ', to: '/zakaznici', icon: 'person', label: 'Zákazníci', permission: 'customers.view' },
  { section: 'PROVOZ', to: '/statistiky', icon: 'bar_chart', label: 'Statistiky objednávek', permission: 'stats.view' },
  { section: 'PROVOZ', to: '/zpravy', icon: 'outgoing_mail', label: 'Zprávy', permission: 'messages.view' },
  // Nastavení (T-985 NS01/NS06): Pekárna and Vzhled at the top; owner-only like their endpoints.
  { section: 'NASTAVENÍ', to: '/nastaveni/pekarna', icon: 'storefront', label: 'Pekárna', permission: 'web.manage' },
  { section: 'NASTAVENÍ', to: '/nastaveni/vzhled', icon: 'palette', label: 'Vzhled', permission: 'web.manage' },
  { section: 'NASTAVENÍ', to: '/casy-vyzvednuti', icon: 'schedule', label: 'Časy vyzvednutí', permission: 'pickup.manage' },
  { section: 'NASTAVENÍ', to: '/doruceni', icon: 'local_shipping', label: 'Doručení', permission: 'delivery.manage' },
  { section: 'NASTAVENÍ', to: '/emaily', icon: 'mail', label: 'E-maily', permission: 'settings.manage' },
  { section: 'NASTAVENÍ', to: '/uzivatele', icon: 'group', label: 'Uživatelé a role', permission: 'users.manage' },
  { section: 'NASTAVENÍ', to: '/napojeni-na-web', icon: 'link', label: 'Napojení na web', permission: 'web.manage' },
  // Průvodce nastavením (T-1203/T-1204): the whole setup in steps + Markdown for AI, next to Napojení na web.
  { section: 'NASTAVENÍ', to: '/pruvodce-nastavenim', icon: 'menu_book', label: 'Průvodce nastavením', permission: 'web.manage' },
  { section: 'NASTAVENÍ', to: '/kategorie-webu', icon: 'storefront', label: 'Kategorie na webu', permission: 'web.manage' },
  { section: 'NASTAVENÍ', to: '/stav-systemu', icon: 'monitor_heart', label: 'Stav systému', permission: 'system.view' },
];

export function navFor(permissions: string[]): NavEntry[] {
  return NAV.filter((n) => permissions.includes(n.permission));
}

/** Where "/" leads: the first area the role may open. */
export function homePath(permissions: string[]): string {
  return navFor(permissions)[0]?.to ?? '/bez-pristupu';
}
