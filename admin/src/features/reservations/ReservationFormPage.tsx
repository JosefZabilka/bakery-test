import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { CartCheck, DayWindow, KnownCustomer, Product, ReservationDetail } from '../../api/types';
import { EMAIL_RE } from '../../auth/auth';
import { addDays, czk, longDate, phone as fmtPhone, pragueToday, shortDate } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { Stepper } from '../../ui/Stepper';
import { useToast } from '../../ui/Toast';
import { useProducts } from '../products/api';
import { lookupCustomers, useReservation } from './api';
import styles from './ReservationFormPage.module.css';

type PublicDay = { date: string; open: boolean; closedReason: string | null; note: string | null };
type WindowsResponse = { date: string; windows: (DayWindow & { state: 'free' | 'full' })[] };
type Fields = Partial<Record<'customer.name' | 'customer.phone' | 'customer.email' | 'items' | 'windowId' | 'date' | 'note', string>>;

const PHONE_RE = /^(\+?420)?\s*\d{3}\s*\d{3}\s*\d{3}$/;
const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');

/** R07 Nová rezervace z telefonu; with an id it edits an existing reservation (R06 "Upravit"). */
export function ReservationFormPage() {
  const params = useParams();
  const editId = params.id ? Number(params.id) : null;
  const existing = useReservation(editId ?? 0, editId !== null);
  if (editId !== null) {
    if (existing.isPending) return <SkeletonRows rows={8} label="Načítáme rezervaci…" />;
    if (existing.isError || !existing.data) {
      return (
        <Alert title="Rezervaci se nepodařilo načíst">
          {existing.error?.message}{' '}
          <Button variant="text" icon="refresh" onClick={() => void existing.refetch()}>
            Zkusit znovu
          </Button>
        </Alert>
      );
    }
    if (existing.data.status === 'cancelled' || existing.data.status === 'picked_up') {
      return (
        <Alert tone="warning" title="Tuto rezervaci už upravit nejde">
          Vyzvednutou ani zrušenou rezervaci nejde měnit. <Link to={`/rezervace/${editId}`}>Zpět na detail</Link>
        </Alert>
      );
    }
    return <ReservationForm key={editId} original={existing.data} />;
  }
  return <ReservationForm original={null} />;
}

function ReservationForm({ original }: { original: ReservationDetail | null }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const today = pragueToday();
  const [customer, setCustomer] = useState({ phone: original?.customer.phone ? fmtPhone(original.customer.phone) : '', email: original?.customer.email ?? '', name: original?.customer.name ?? '' });
  const [known, setKnown] = useState<KnownCustomer | null>(null);
  const [date, setDate] = useState(original?.pickupDate ?? today);
  const [windowId, setWindowId] = useState<number | null>(original?.window.id ?? null);
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries((original?.items ?? []).map((i) => [i.productId, i.qty])));
  const [note, setNote] = useState(original?.note ?? '');
  const [fields, setFields] = useState<Fields>({});
  const [formError, setFormError] = useState<{ title: string; message: string; tone: 'danger' | 'warning' } | null>(null);
  const [saving, setSaving] = useState(false);
  const idempotency = useRef(newKey());
  const summaryRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = `${original ? `Upravit rezervaci ${original.number}` : 'Nová rezervace'} · Pekárna U Lípy`;
    if (!original) phoneRef.current?.focus();
  }, [original]);

  const days = useQuery({ queryKey: ['public', 'days'], queryFn: () => api.get<{ days: PublicDay[] }>('/public/days'), staleTime: 60_000 });
  const windows = useQuery({ queryKey: ['public', 'windows', date], queryFn: () => api.get<WindowsResponse>(`/public/pickup-windows?date=${date}`) });
  const products = useProducts({ date });

  // Day chips: today + the next 7 days (the website's calendar), closed ones disabled.
  const dayChips = useMemo(() => {
    const byDate = new Map((days.data?.days ?? []).map((d) => [d.date, d]));
    return Array.from({ length: 8 }, (_, i) => {
      const d = addDays(today, i);
      const info = byDate.get(d);
      return { date: d, open: i === 0 ? true : (info?.open ?? true), label: i === 0 ? 'Dnes' : i === 1 ? 'Zítra' : shortDate(d).split(' ')[0] ?? '', sub: shortDate(d).split(' ').slice(1).join(' ') };
    });
  }, [days.data, today]);

  // Own pieces don't count against the stock while editing the same day.
  const ownQty = (productId: number) => (original && original.pickupDate === date ? (original.items.find((i) => i.productId === productId)?.qty ?? 0) : 0);
  const maxFor = (p: Product): number | null => {
    const s = p.stock;
    if (!s) return 0;
    if (!s.baked) return ownQty(p.id);
    return s.remaining === null ? null : s.remaining + ownQty(p.id);
  };

  const list = products.data?.products ?? [];
  const chosen = list.filter((p) => (qty[p.id] ?? 0) > 0);
  const pieces = chosen.reduce((s, p) => s + (qty[p.id] ?? 0), 0);
  // Price shown = current price; an edit keeps the stored price of lines already on the order (server rule).
  const priceOf = (p: Product) => original?.items.find((i) => i.productId === p.id)?.unitPriceCzk ?? p.priceCzk;
  const total = chosen.reduce((s, p) => s + (qty[p.id] ?? 0) * priceOf(p), 0);
  const win = windows.data?.windows.find((w) => w.id === windowId) ?? null;
  const winFull = win ? win.free <= 0 && !(original && original.window.id === win.id && original.pickupDate === date) : false;

  const setLine = (id: number, n: number) => {
    setQty((q) => ({ ...q, [id]: n }));
    setFields((f) => ({ ...f, items: undefined }));
  };

  const lookup = async (by: { phone?: string; email?: string }) => {
    try {
      const found = (await lookupCustomers(by))[0] ?? null;
      setKnown(found);
      if (found) {
        setFields((f) => ({ ...f, 'customer.name': undefined, 'customer.phone': undefined, 'customer.email': undefined }));
        setCustomer((c) => ({
          phone: c.phone || (found.phone ? fmtPhone(found.phone) : ''),
          email: c.email || found.email || '',
          name: c.name || found.name,
        }));
      }
    } catch {
      // Lookup is a convenience; typing the data by hand still works.
    }
  };

  const validate = (): Fields => {
    const f: Fields = {};
    if (!customer.name.trim()) f['customer.name'] = 'Vyplňte jméno a příjmení.';
    if (customer.phone.trim() && !PHONE_RE.test(customer.phone.trim())) f['customer.phone'] = 'Zadejte telefon ve tvaru 601 234 567.';
    if (customer.email.trim() && !EMAIL_RE.test(customer.email.trim())) f['customer.email'] = 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
    if (!customer.phone.trim() && !customer.email.trim()) f['customer.phone'] = 'Vyplňte telefon nebo e-mail.';
    if (!windowId) f.windowId = 'Vyberte čas vyzvednutí.';
    if (pieces === 0) f.items = 'Přidejte aspoň jeden produkt.';
    return f;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const f = validate();
    setFields(f);
    if (Object.keys(f).length > 0) {
      setFormError({ tone: 'danger', title: 'Rezervaci nejde uložit', message: 'Opravte zvýrazněná pole.' });
      summaryRef.current?.focus();
      return;
    }
    const body = {
      date,
      windowId,
      items: chosen.map((p) => ({ productId: p.id, qty: qty[p.id] ?? 0 })),
      customer: { name: customer.name.trim(), phone: customer.phone.trim() || null, email: customer.email.trim() || null },
      note: note.trim() || null,
      allowWindowOverbook: true,
    };
    setSaving(true);
    try {
      const saved = original
        ? (await api.patch<{ reservation: ReservationDetail }>(`/admin/reservations/${original.id}`, body)).reservation
        : (await api.post<{ reservation: ReservationDetail }>('/admin/reservations', body, { 'Idempotency-Key': idempotency.current })).reservation;
      void qc.invalidateQueries({ queryKey: ['reservations'] });
      void qc.invalidateQueries({ queryKey: ['production'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      toast.show({ message: original ? `Rezervace ${saved.number} uložena` : `Rezervace ${saved.number} zapsána jako potvrzená` });
      navigate(`/rezervace/${saved.id}`);
    } catch (err) {
      idempotency.current = newKey();
      if (err instanceof ApiError) {
        if (err.code === 'stock_changed') {
          const cart = err.extra.cart as CartCheck | undefined;
          if (cart) setQty(Object.fromEntries(cart.items.map((i) => [i.productId, i.qty])));
          void products.refetch();
          setFormError({ tone: 'warning', title: 'Mezitím se změnilo, kolik kusů zbývá', message: 'Počty jsme snížili na to, co zbývá. Zkontrolujte je se zákazníkem a uložte znovu.' });
        } else if (err.code === 'validation_failed') {
          setFields(err.fields as Fields);
          setFormError({ tone: 'danger', title: 'Rezervaci nejde uložit', message: err.message });
        } else {
          setFormError({ tone: 'danger', title: 'Rezervaci se nepodařilo uložit', message: `${err.message} Zadané údaje zůstaly ve formuláři.` });
        }
      }
      summaryRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const fieldErrors = Object.values(fields).filter(Boolean);
  // The validation summary goes away once every highlighted field is fixed.
  const shownError = formError && formError.title === 'Rezervaci nejde uložit' && fieldErrors.length === 0 ? null : formError;
  const categories = groupByCategory(list);

  return (
    <form className={styles.page} onSubmit={(e) => void submit(e)} noValidate>
      <PageHeader
        back={
          <Link to={original ? `/rezervace/${original.id}` : '/rezervace'} className={styles.back}>
            <Icon name="arrow_back" />
            {original ? `Rezervace ${original.number}` : 'Rezervace'}
          </Link>
        }
        title={original ? `Upravit rezervaci ${original.number}` : 'Nová rezervace z telefonu'}
        lead={original ? 'Zákazník s e-mailem dostane e-mail o změně.' : 'Uloží se rovnou jako potvrzená. Zákazník s e-mailem dostane potvrzení.'}
      />

      <div ref={summaryRef} tabIndex={-1} className={styles.summaryAnchor}>
        {shownError ? (
          <Alert tone={shownError.tone} title={shownError.title}>
            {shownError.message}
            {fieldErrors.length > 1 ? (
              <ul className={styles.errorList}>
                {fieldErrors.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : null}
          </Alert>
        ) : null}
      </div>

      <div className={styles.grid}>
        <div className={styles.main}>
          <Card title="Zákazník">
            <div className={styles.row3}>
              <Input
                ref={phoneRef}
                label="Telefon"
                type="tel"
                autoComplete="off"
                inputMode="tel"
                placeholder="601 234 567"
                value={customer.phone}
                error={fields['customer.phone']}
                onChange={(e) => {
                  setCustomer((c) => ({ ...c, phone: e.target.value }));
                  setFields((f) => ({ ...f, 'customer.phone': undefined }));
                }}
                onBlur={() => {
                  if (PHONE_RE.test(customer.phone.trim())) void lookup({ phone: customer.phone.trim() });
                }}
              />
              <Input
                label="E-mail"
                type="email"
                autoComplete="off"
                placeholder="jmeno@domena.cz"
                helper="Pošleme na něj potvrzení."
                value={customer.email}
                error={fields['customer.email']}
                onChange={(e) => {
                  setCustomer((c) => ({ ...c, email: e.target.value }));
                  setFields((f) => ({ ...f, 'customer.email': undefined, 'customer.phone': undefined }));
                }}
                onBlur={() => {
                  if (!known && EMAIL_RE.test(customer.email.trim())) void lookup({ email: customer.email.trim() });
                }}
              />
              <Input label="Jméno a příjmení" autoComplete="off" value={customer.name} error={fields['customer.name']} onChange={(e) => {
                  setCustomer((c) => ({ ...c, name: e.target.value }));
                  setFields((f) => ({ ...f, 'customer.name': undefined }));
                }} />
            </div>
            {known ? (
              <p className={styles.known} role="status">
                <Icon name="check" size={16} /> Známý zákazník: {known.name} · {known.reservations} rezervací
                {known.lastPickupDate ? `, naposledy ${shortDate(known.lastPickupDate)}` : ''} – údaje jsme doplnili.
              </p>
            ) : null}
          </Card>

          <Card title="Vyzvednutí">
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>Den</legend>
              <div className={styles.days}>
                {dayChips.map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    className={styles.day}
                    aria-pressed={date === d.date}
                    disabled={!d.open}
                    onClick={() => {
                      setDate(d.date);
                      setWindowId(null);
                    }}
                  >
                    <span className="t-body-strong">{d.label}</span>
                    <span className="t-small">{d.open ? d.sub : 'zavřeno'}</span>
                  </button>
                ))}
                <label className={styles.otherDay}>
                  <span className="t-small t-secondary">Jiný den</span>
                  <input
                    type="date"
                    min={today}
                    value={date}
                    onChange={(e) => {
                      if (e.target.value) {
                        setDate(e.target.value);
                        setWindowId(null);
                      }
                    }}
                  />
                </label>
              </div>
            </fieldset>
            <fieldset className={styles.fieldset} aria-describedby={fields.windowId ? 'window-error' : undefined}>
              <legend className={styles.legend}>Čas · {longDate(date)}</legend>
              {windows.isPending ? (
                <SkeletonRows rows={1} />
              ) : windows.isError ? (
                <Alert title="Časy se nepodařilo načíst">
                  <Button variant="text" icon="refresh" onClick={() => void windows.refetch()}>
                    Zkusit znovu
                  </Button>
                </Alert>
              ) : windows.data.windows.length === 0 ? (
                <p className="t-secondary">V tento den máte zavřeno. Vyberte jiný den.</p>
              ) : (
                <div className={styles.windows}>
                  {windows.data.windows.map((w) => {
                    const mine = original?.window.id === w.id && original.pickupDate === date;
                    const full = w.free <= 0 && !mine;
                    return (
                      <label key={w.id} className={`${styles.window} ${windowId === w.id ? styles.windowOn : ''}`}>
                        <input
                          type="radio"
                          name="window"
                          className="visually-hidden"
                          checked={windowId === w.id}
                          onChange={() => {
                            setWindowId(w.id);
                            setFields((f) => ({ ...f, windowId: undefined }));
                          }}
                        />
                        <span className="t-body-strong">
                          {w.start.replace(/^0/, '')}–{w.end.replace(/^0/, '')}
                        </span>
                        <span className={`t-small ${full ? styles.full : 't-secondary'}`}>{full ? 'plno' : `volno ${w.free} z ${w.capacity}`}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {fields.windowId ? (
                <p id="window-error" className={styles.fieldError}>
                  <Icon name="error" size={16} />
                  {fields.windowId}
                </p>
              ) : null}
              {winFull ? (
                <Alert tone="warning" title="Tento čas je plný">
                  Rezervaci přesto uložíte. Web ho dál ukazuje jako plný.
                </Alert>
              ) : null}
            </fieldset>
          </Card>

          <Card title="Produkty" flush>
            {fields.items ? (
              <p className={`${styles.fieldError} ${styles.padded}`}>
                <Icon name="error" size={16} />
                {fields.items}
              </p>
            ) : null}
            {products.isPending ? (
              <div className={styles.padded}>
                <SkeletonRows rows={6} label="Načítáme produkty…" />
              </div>
            ) : products.isError && !products.data ? (
              <div className={styles.padded}>
                <Alert title="Produkty se nepodařilo načíst">
                  <Button variant="text" icon="refresh" onClick={() => void products.refetch()}>
                    Zkusit znovu
                  </Button>
                </Alert>
              </div>
            ) : (
              <table className={styles.products}>
                <caption className="visually-hidden">Produkty na {longDate(date)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Produkt</th>
                    <th scope="col" className={styles.num}>
                      Cena
                    </th>
                    <th scope="col">Zbývá</th>
                    <th scope="col" className={styles.qtyCol}>
                      Počet
                    </th>
                  </tr>
                </thead>
                {categories.map(([cat, items]) => (
                  <tbody key={cat}>
                    <tr className={styles.catRow}>
                      <th scope="rowgroup" colSpan={4}>
                        {cat}
                      </th>
                    </tr>
                    {items.map((p) => {
                      const max = maxFor(p);
                      const value = qty[p.id] ?? 0;
                      const notBaked = p.stock !== null && !p.stock.baked && ownQty(p.id) === 0;
                      return (
                        <tr key={p.id} className={notBaked ? styles.mutedRow : undefined}>
                          <td>
                            <span className="t-body-strong">{p.name}</span>
                            {!p.visibleOnWeb ? <span className={styles.hidden}> · skryto na webu</span> : null}
                          </td>
                          <td className={styles.num}>{czk(priceOf(p))}</td>
                          <td>
                            <StockCell p={p} extra={ownQty(p.id)} />
                          </td>
                          <td className={styles.qtyCol}>
                            <Stepper label={p.name} value={value} max={max} onChange={(n) => setLine(p.id, n)} disabled={notBaked && value === 0} />
                            {max !== null && value > max ? <span className={styles.over}>Zbývá jen {max}</span> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
              </table>
            )}
          </Card>

          <Card title="Poznámka">
            <label htmlFor="note" className="visually-hidden">
              Poznámka k rezervaci
            </label>
            <textarea id="note" className={styles.textarea} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Např. nakrájet chléb" aria-invalid={fields.note ? true : undefined} />
            {fields.note ? <p className={styles.fieldError}>{fields.note}</p> : null}
          </Card>
        </div>

        <aside className={styles.side} aria-label="Souhrn rezervace">
          <Card title="Souhrn">
            {chosen.length === 0 ? (
              <p className="t-secondary">Zatím nic. Přidejte produkty tlačítkem +.</p>
            ) : (
              <ul className={styles.lines}>
                {chosen.map((p) => (
                  <li key={p.id}>
                    <span>
                      {qty[p.id]}× {p.name}
                    </span>
                    <span>{czk((qty[p.id] ?? 0) * priceOf(p))}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className={styles.totals}>
              <dt>Vyzvednutí</dt>
              <dd>{win ? `${shortDate(date)}, ${win.start.replace(/^0/, '')}–${win.end.replace(/^0/, '')}` : shortDate(date)}</dd>
              <dt>Kusů</dt>
              <dd>{pieces}</dd>
              <dt className="t-body-strong">Celkem</dt>
              <dd className="t-body-strong">{czk(total)}</dd>
            </dl>
            <Button type="submit" fullWidth loading={saving}>
              {original ? 'Uložit změny' : 'Uložit rezervaci'}
            </Button>
            <p className="t-small t-secondary">Platí se při vyzvednutí.</p>
          </Card>
        </aside>
      </div>
    </form>
  );
}

function StockCell({ p, extra }: { p: Product; extra: number }) {
  const s = p.stock;
  if (!s) return null;
  if (!s.baked) return <span className="t-small t-secondary">Tento den nepečeme</span>;
  if (s.remaining === null) return <span className="t-small t-secondary">bez limitu</span>;
  const left = s.remaining + extra;
  if (left === 0) return <Badge tone="danger">Vyprodáno</Badge>;
  if (left <= 5) return <Badge tone="warning">{`Poslední ${left} ks`}</Badge>;
  return <span className="t-small t-secondary">{left} ks</span>;
}

function groupByCategory(list: Product[]): [string, Product[]][] {
  const map = new Map<string, Product[]>();
  for (const p of list) map.set(p.category.name, [...(map.get(p.category.name) ?? []), p]);
  return [...map.entries()];
}
