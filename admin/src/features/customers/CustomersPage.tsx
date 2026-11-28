import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { czk, numericDate, phone, plural, pragueToday } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Menu } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { STATE_BADGE, useCustomers, type CustomerRow, type ListFilters } from './api';
import styles from './CustomersPage.module.css';

const STATES = [
  { id: 'all', label: 'Vše', mobile: 'Všichni' },
  { id: 'active', label: 'Aktivní', mobile: 'Aktivní' },
  { id: 'blocked', label: 'Blokované', mobile: 'Blokovaní' },
  { id: 'anonymised', label: 'Anonymizované', mobile: 'Anonymizovaní' },
] as const;
const ORDERS = [
  { id: 'any', label: 'všechny' },
  { id: 'none', label: 'bez objednávky' },
  { id: '1-4', label: '1–4' },
  { id: '5plus', label: '5 a více' },
] as const;
/** Sort options with the direction the K02 menu means («nejnovější», «nejvíc», «A–Z»). */
const SORTS = [
  { id: 'last_order', dir: 'desc', label: 'Poslední objednávka (nejnovější)', short: 'poslední objednávka' },
  { id: 'spent', dir: 'desc', label: 'Utraceno (nejvíc)', short: 'utraceno' },
  { id: 'orders', dir: 'desc', label: 'Počet objednávek (nejvíc)', short: 'počet objednávek' },
  { id: 'name', dir: 'asc', label: 'Jméno (A–Z)', short: 'jméno' },
  { id: 'registered', dir: 'desc', label: 'Registrace (nejnovější)', short: 'registrace' },
] as const;

/** URL ↔ filters (?stav=&objednavky=&q=&razeni=&strana=), so «zpět» from the detail keeps the view. */
export function readListFilters(params: URLSearchParams): ListFilters {
  const state = STATES.find((s) => s.id === params.get('stav'))?.id ?? 'all';
  const orders = ORDERS.find((o) => o.id === params.get('objednavky'))?.id ?? 'any';
  const sort = SORTS.find((s) => s.id === params.get('razeni')) ?? SORTS[0];
  const page = Math.max(1, Number(params.get('strana') ?? 1) || 1);
  return { state, orders, q: params.get('q') ?? '', sort: sort.id, dir: sort.dir, page, perPage: 10 };
}

export const customersCount = (n: number) => `${n} ${plural(n, 'zákazník', 'zákazníci', 'zákazníků')}`;

/** «26. 11. 2026» from an ISO moment (Prague day). */
const day = (iso: string | null) => (iso ? numericDate(pragueToday(new Date(iso))) : null);

/** K01–K07, KM01: registered customers with state tabs, orders filter, sort menu, search, pages. */
export function CustomersPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const filters = readListFilters(params);
  const list = useCustomers(filters);
  const [search, setSearch] = useState(filters.q);

  useEffect(() => {
    document.title = 'Zákazníci · Pekárna U Lípy';
  }, []);
  // Debounced search (300 ms) into the URL; a new query starts on page 1.
  useEffect(() => {
    if (search.trim() === filters.q) return undefined;
    const t = window.setTimeout(() => update({ q: search.trim(), strana: '' }), 300);
    return () => window.clearTimeout(t);
  });

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  }

  const data = list.data;
  const rows = data?.customers ?? [];
  const counts = data?.counts;
  const sort = SORTS.find((s) => s.id === filters.sort) ?? SORTS[0];
  const ordersLabel = ORDERS.find((o) => o.id === filters.orders)?.label ?? 'všechny';
  const noCustomersAtAll = data !== undefined && data.counts.all === 0 && filters.q === '' && filters.orders === 'any';
  const detailLink = (id: number) => `/zakaznici/${id}${params.toString() ? `?${params.toString()}` : ''}`;
  const countText = list.isPending ? 'Načítám…' : list.isError ? '' : data ? customersCount(data.total) : '';

  return (
    <div className={styles.page}>
      <PageHeader title="Zákazníci" lead="Lidé s účtem na webu. Hosté bez účtu tu nejsou – jejich objednávky najdete v Rezervacích." />
      <div className={styles.desktopOnly}>
        <Tabs
          label="Stav účtu"
          idPrefix="zakaznici"
          tabs={STATES.map((s) => ({ id: s.id, label: `${s.label} ${counts ? counts[s.id] : ''}`.trim() }))}
          value={filters.state}
          onChange={(id) => update({ stav: id === 'all' ? '' : id, strana: '' })}
        />
      </div>
      <div className={styles.filters}>
        <div className={styles.search}>
          <Icon name="search" size={16} className={styles.searchIcon} />
          <input type="search" aria-label="Hledat zákazníka" placeholder="Hledat jméno, e-mail nebo telefon" value={search} onChange={(e) => setSearch(e.target.value)} className={styles.searchInput} />
        </div>
        <Select
          label="Stav účtu"
          className={`${styles.mobileOnly} ${styles.stateSelect}`}
          value={filters.state}
          options={STATES.map((s) => ({ value: s.id, label: `${s.mobile}${counts ? ` ${counts[s.id]}` : ''}` }))}
          onChange={(e) => update({ stav: e.target.value === 'all' ? '' : e.target.value, strana: '' })}
        />
        <Menu
          label="Filtr objednávek"
          align="left"
          width={220}
          triggerClassName={`${styles.selectTrigger} ${styles.ordersTrigger}`}
          trigger={
            <>
              <span>Objednávky: {ordersLabel}</span>
              <Icon name="keyboard_arrow_down" />
            </>
          }
          items={ORDERS.map((o) => ({ label: o.id === 'any' ? 'Všechny' : o.label[0]?.toUpperCase() + o.label.slice(1), checked: o.id === filters.orders, onSelect: () => update({ objednavky: o.id === 'any' ? '' : o.id, strana: '' }) }))}
        />
        <Menu
          label="Řazení"
          width={290}
          triggerClassName={`${styles.selectTrigger} ${styles.sortTrigger}`}
          trigger={
            <>
              <span>Řadit: {sort.short}</span>
              <Icon name="keyboard_arrow_down" />
            </>
          }
          items={SORTS.map((s) => ({ label: s.label, checked: s.id === sort.id, onSelect: () => update({ razeni: s.id === 'last_order' ? '' : s.id, strana: '' }) }))}
        />
        <span className={`t-small t-muted ${styles.count}`} aria-live="polite">
          {countText}
          <span className={styles.mobileOnly}>{data && data.total > 0 ? ` · seřazeno podle: ${sort.short}` : ''}</span>
        </span>
      </div>

      {list.isError ? (
        <div className={styles.errorRow}>
          <Alert title="Seznam zákazníků se nepodařilo načíst">Spojení se serverem vypadlo. Zkuste to znovu – nic se neztratilo.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : list.isPending ? (
        <ListSkeleton />
      ) : noCustomersAtAll ? (
        <div className={styles.card}>
          <EmptyState icon="person" title="Zatím tu nikdo není" action={<ButtonLink to="/rezervace" variant="secondary" icon="receipt_long">Přejít na Rezervace</ButtonLink>}>
            Zákazník se tu objeví, jakmile si na webu založí účet. Rezervace hostů bez účtu najdete v Rezervacích.
          </EmptyState>
        </div>
      ) : rows.length === 0 ? (
        <div className={styles.card}>
          {filters.q ? (
            <EmptyState
              icon="search"
              title="Nikoho jsme nenašli"
              action={
                <span className={styles.emptyActions}>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch('');
                      update({ q: '', strana: '' });
                    }}
                  >
                    Vymazat hledání
                  </Button>
                  <Button variant="text" onClick={() => navigate(`/rezervace?den=tyden&q=${encodeURIComponent(filters.q)}`)}>
                    Hledat v Rezervacích
                  </Button>
                </span>
              }
            >
              {`Pro „${filters.q}“ tu není žádný zákazník s účtem. Zkontrolujte překlep nebo hledejte podle e-mailu či telefonu. Hosté bez účtu jsou v Rezervacích.`}
            </EmptyState>
          ) : filters.state === 'blocked' ? (
            <EmptyState icon="block" title="Nikdo není zablokovaný">
              Zablokovaný zákazník se nepřihlásí a nemůže rezervovat.
            </EmptyState>
          ) : (
            <EmptyState icon="search" title="Tady nikdo není" action={<Button variant="secondary" onClick={() => setParams({}, { replace: true })}>Zrušit filtry</Button>}>
              Pro zvolený stav a počet objednávek tu není žádný zákazník.
            </EmptyState>
          )}
        </div>
      ) : (
        <div id="zakaznici-panel" role="tabpanel" aria-labelledby={`zakaznici-tab-${filters.state}`} className={list.isPlaceholderData ? styles.refreshing : undefined}>
          <div className={`${styles.card} ${styles.desktopOnly}`}>
            <table className={styles.table}>
              <caption className="visually-hidden">Zákazníci</caption>
              <thead>
                <tr>
                  <SortHeader label="Zákazník" dir={sort.dir} active={sort.id === 'name'} />
                  <th scope="col" className={styles.phoneCol}>
                    Telefon
                  </th>
                  <SortHeader label="Objednávky" dir={sort.dir} active={sort.id === 'orders'} right className={styles.numCol} />
                  <SortHeader label="Utraceno" dir={sort.dir} active={sort.id === 'spent'} right className={styles.numCol} />
                  <SortHeader label="Poslední objednávka" dir={sort.dir} active={sort.id === 'last_order'} className={styles.dateCol} />
                  <SortHeader label="Registrace" dir={sort.dir} active={sort.id === 'registered'} className={styles.regCol} />
                  <th scope="col" className={styles.stateCol}>
                    Stav
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className={styles.row} onClick={() => navigate(detailLink(c.id))}>
                    <td>
                      <Link to={detailLink(c.id)} className={styles.person} onClick={(e) => e.stopPropagation()}>
                        <Avatar c={c} />
                        <span className={styles.nameBox}>
                          <span className={c.state === 'anonymised' ? styles.nameMuted : styles.name}>{c.name}</span>
                          <span className={styles.sub}>{c.state === 'anonymised' ? 'Osobní údaje odstraněny' : c.email}</span>
                        </span>
                      </Link>
                    </td>
                    <td className={`${styles.phoneCol} t-secondary`}>{c.state === 'anonymised' ? '–' : c.phone ? phone(c.phone) : 'Nevyplněno'}</td>
                    <td className={styles.numCol}>{c.orders}</td>
                    <td className={styles.numCol}>{czk(c.spentCzk)}</td>
                    <td className={`${styles.dateCol} t-secondary`}>{day(c.lastOrderAt) ?? 'Zatím žádná'}</td>
                    <td className={`${styles.regCol} t-secondary`}>{day(c.registeredAt) ?? '–'}</td>
                    <td className={styles.stateCol}>
                      <Badge tone={STATE_BADGE[c.state].tone}>{STATE_BADGE[c.state].label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className={`${styles.cards} ${styles.mobileOnly}`}>
            {rows.map((c) => (
              <li key={c.id}>
                <Link to={detailLink(c.id)} className={styles.cardLink}>
                  <Avatar c={c} />
                  <span className={styles.cardText}>
                    <span className={styles.cardTitle}>
                      <span className={c.state === 'anonymised' ? styles.nameMuted : styles.name}>{c.name}</span>
                      {c.state !== 'active' ? <Badge tone={STATE_BADGE[c.state].tone}>{STATE_BADGE[c.state].label}</Badge> : null}
                    </span>
                    <span className={styles.sub}>{c.state === 'anonymised' ? 'Osobní údaje odstraněny' : c.email}</span>
                    <span className="t-small t-secondary">
                      {c.orders} obj. · {czk(c.spentCzk)}
                      {c.lastOrderAt ? ` · naposledy ${(day(c.lastOrderAt) ?? '').replace(/ \d{4}$/, '')}` : ''}
                    </span>
                  </span>
                  <Icon name="chevron_right" className={styles.chevron} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data && rows.length > 0 && (data.page > 1 || data.hasMore) ? (
        <div className={styles.pager}>
          <span className="t-small t-muted">
            Zobrazeno {(data.page - 1) * data.perPage + 1}–{(data.page - 1) * data.perPage + rows.length} z {data.total}
          </span>
          <span className={styles.pagerButtons}>
            {data.page > 1 ? (
              <Button variant="secondary" icon="chevron_left" onClick={() => update({ strana: data.page - 1 > 1 ? String(data.page - 1) : '' })}>
                Předchozí strana
              </Button>
            ) : null}
            {data.hasMore ? (
              <Button variant="secondary" onClick={() => update({ strana: String(data.page + 1) })}>
                Další strana
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function SortHeader({ label, active, dir, right = false, className }: { label: string; active: boolean; dir: 'asc' | 'desc'; right?: boolean; className?: string }) {
  return (
    <th scope="col" className={[className ?? '', active ? styles.sorted : ''].join(' ')} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} style={right ? { textAlign: 'right' } : undefined}>
      <span className={styles.th}>
        {label}
        {active ? <Icon name="swap_vert" size={16} /> : null}
      </span>
    </th>
  );
}

function Avatar({ c }: { c: Pick<CustomerRow, 'state' | 'initials'> }) {
  return (
    <span className={styles.avatar} aria-hidden="true">
      {c.state === 'anonymised' ? <Icon name="person_off" size={16} /> : c.initials}
    </span>
  );
}

function ListSkeleton() {
  return (
    <div className={styles.card} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme zákazníky…</span>
      <div className={`${styles.skeletonHead} ${styles.desktopOnly}`} aria-hidden="true" />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <div key={i} className={styles.skeletonRow} aria-hidden="true">
          <span className={styles.person}>
            <Skeleton width={32} height={32} />
            <span className={styles.nameBox}>
              <Skeleton width={160} height={12} />
              <Skeleton width={200} height={10} />
            </span>
          </span>
          <Skeleton width={110} height={12} />
          <Skeleton width={30} height={12} />
          <Skeleton width={64} height={12} />
          <Skeleton width={90} height={12} />
          <Skeleton width={80} height={12} />
          <Skeleton width={64} height={20} />
        </div>
      ))}
    </div>
  );
}
