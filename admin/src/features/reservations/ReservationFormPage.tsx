import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { CartCheck, DayWindow, KnownCustomer, Product, ReservationDetail } from '../../api/types';
import { EMAIL_RE } from '../../auth/auth';
import { addDays, czk, isoWeekday, longDate, phone as fmtPhone, plural, pragueToday, shortDate } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { useProducts } from '../products/api';
import { lookupCustomers, useReservation } from './api';
import { windowLabel } from './ReservationsPage';
import styles from './ReservationFormPage.module.css';

type PublicDay = { date: string; open: boolean; closedReason: string | null };
type PublicSettings = { openingHours: { weekday: number }[] };
type WindowsResponse = { date: string; windows: DayWindow[] };
type Field = 'customer.name' | 'customer.phone' | 'customer.email' | 'items' | 'windowId' | 'date' | 'note';
type Fields = Partial<Record<Field | `qty.${number}`, string>>;
type Line = { productId: number; qty: string };

const PHONE_RE = /^(\+?420)?\s*\d{3}\s*\d{3}\s*\d{3}$/;
const DAYS_SHOWN = 14;
const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');

/** R07 Nová rezervace (phone order); with an id it edits an existing reservation (R06 «Upravit»). */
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

/** Remaining-stock badge (T-921 product status rules). */
export function remainingBadge(left: number | null): { tone: 'neutral' | 'warning' | 'danger'; label: string } {
  if (left === null) return { tone: 'neutral', label: 'Bez limitu' };
  if (left <= 0) return { tone: 'danger', label: 'Vyprodáno' };
  if (left <= 5) return { tone: 'warning', label: `Poslední ${left} ks` };
  return { tone: 'neutral', label: `Zbývá ${left} ks` };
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
  const [lines, setLines] = useState<Line[]>(() => (original?.items ?? []).map((i) => ({ productId: i.productId, qty: String(i.qty) })));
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

  const settings = useQuery({ queryKey: ['public', 'settings'], queryFn: () => api.get<PublicSettings>('/public/settings'), staleTime: 60_000 });
  const days = useQuery({ queryKey: ['public', 'days'], queryFn: () => api.get<{ days: PublicDay[] }>('/public/days'), staleTime: 60_000 });
  const windows = useQuery({ queryKey: ['public', 'windows', date], queryFn: () => api.get<WindowsResponse>(`/public/pickup-windows?date=${date}`) });
  const products = useProducts({ date });

  // Den: today + 13 days; closed weekdays and exceptional closed days can't be picked.
  const dayOptions = useMemo(() => {
    const openWeekdays = new Set((settings.data?.openingHours ?? []).map((h) => h.weekday));
    const byDate = new Map((days.data?.days ?? []).map((d) => [d.date, d]));
    const list = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
    if (original && !list.includes(original.pickupDate)) list.unshift(original.pickupDate);
    return list.map((d) => {
      const info = byDate.get(d);
      const closed = info ? !info.open : settings.data ? !openWeekdays.has(isoWeekday(d)) : false;
      return { value: d, label: `${shortDate(d)} ${d.slice(0, 4)}${closed ? ' – zavřeno' : ''}`, closed };
    });
  }, [settings.data, days.data, today, original]);

  // Own pieces don't count against the stock while editing the same day.
  const ownQty = (productId: number) => (original && original.pickupDate === date ? (original.items.find((i) => i.productId === productId)?.qty ?? 0) : 0);
  const leftFor = (p: Product): number | null => {
    const s = p.stock;
    if (!s) return 0;
    if (!s.baked) return ownQty(p.id);
    return s.remaining === null ? null : s.remaining + ownQty(p.id);
  };
  const catalogue = products.data?.products ?? [];
  const byId = new Map(catalogue.map((p) => [p.id, p]));
  const priceOf = (id: number) => original?.items.find((i) => i.productId === id)?.unitPriceCzk ?? byId.get(id)?.priceCzk ?? 0;
  const nameOf = (id: number) => byId.get(id)?.name ?? original?.items.find((i) => i.productId === id)?.name ?? `#${id}`;
  const qtyOf = (l: Line) => (/^\d+$/.test(l.qty) ? Number(l.qty) : 0);
  const pieces = lines.reduce((s, l) => s + qtyOf(l), 0);
  const total = lines.reduce((s, l) => s + qtyOf(l) * priceOf(l.productId), 0);
  const win = windows.data?.windows.find((w) => w.id === windowId) ?? null;
  const mine = (w: DayWindow) => Boolean(original && original.window.id === w.id && original.pickupDate === date);
  const winFull = win ? win.free <= 0 && !mine(win) : false;

  const clear = (...keys: (keyof Fields)[]) => setFields((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !keys.includes(k as keyof Fields))));

  const lookup = async (by: { phone?: string; email?: string }) => {
    try {
      const found = (await lookupCustomers(by))[0] ?? null;
      setKnown(found);
      if (found) {
        clear('customer.name', 'customer.phone', 'customer.email');
        setCustomer((c) => ({ phone: c.phone || (found.phone ? fmtPhone(found.phone) : ''), email: c.email || found.email || '', name: c.name || found.name }));
      }
    } catch {
      // Lookup is a convenience; typing the data by hand still works.
    }
  };

  const lineError = (l: Line): string | null => {
    const p = byId.get(l.productId);
    if (!/^\d+$/.test(l.qty) || Number(l.qty) < 1) return 'Zadejte aspoň 1 ks.';
    const left = p ? leftFor(p) : null;
    if (left !== null && Number(l.qty) > left) return left === 0 ? 'Na tento den už nezbývá.' : `Zbývá jen ${left} ks.`;
    return null;
  };

  const validate = (): Fields => {
    const f: Fields = {};
    if (customer.phone.trim() && !PHONE_RE.test(customer.phone.trim())) f['customer.phone'] = 'Zadejte 9 číslic, např. 602 118 940.';
    if (!customer.phone.trim() && !customer.email.trim()) f['customer.phone'] = 'Vyplňte telefon, nebo aspoň e-mail.';
    if (!customer.name.trim()) f['customer.name'] = 'Vyplňte jméno, ať víme, komu rezervaci vydat.';
    if (customer.email.trim() && !EMAIL_RE.test(customer.email.trim())) f['customer.email'] = 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
    if (!windowId) f.windowId = 'Vyberte čas vyzvednutí.';
    if (lines.length === 0) f.items = 'Přidejte aspoň jeden produkt.';
    for (const l of lines) {
      const e = lineError(l);
      if (e) f[`qty.${l.productId}`] = e;
    }
    return f;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const f = validate();
    setFields(f);
    if (Object.keys(f).length > 0) {
      setFormError({ tone: 'danger', title: 'Rezervaci nejde uložit', message: 'Vyplněné údaje zůstaly zachované.' });
      summaryRef.current?.focus();
      return;
    }
    const body = {
      date,
      windowId,
      items: lines.map((l) => ({ productId: l.productId, qty: qtyOf(l) })),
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
      toast.show({ message: original ? `Rezervace ${saved.number} je uložená.` : `Rezervace ${saved.number} je zapsaná jako potvrzená.` });
      navigate(`/rezervace/${saved.id}`);
    } catch (err) {
      idempotency.current = newKey();
      if (err instanceof ApiError && err.code === 'stock_changed') {
        const cart = err.extra.cart as CartCheck | undefined;
        if (cart) setLines(cart.items.filter((i) => i.qty > 0).map((i) => ({ productId: i.productId, qty: String(i.qty) })));
        void products.refetch();
        setFormError({ tone: 'warning', title: 'Mezitím se změnilo, kolik kusů zbývá', message: 'Počty jsme snížili na to, co zbývá. Zkontrolujte je se zákazníkem a uložte znovu.' });
      } else if (err instanceof ApiError && err.code === 'validation_failed') {
        setFields(err.fields as Fields);
        setFormError({ tone: 'danger', title: 'Rezervaci nejde uložit', message: 'Vyplněné údaje zůstaly zachované.' });
      } else {
        setFormError({ tone: 'danger', title: 'Rezervaci se nepodařilo uložit', message: `${err instanceof ApiError ? err.message : 'Něco se pokazilo.'} Vyplněné údaje zůstaly zachované.` });
      }
      summaryRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const errorCount = Object.values(fields).filter(Boolean).length;
  // The validation summary goes away once every highlighted field is fixed.
  const shownError = formError && formError.title === 'Rezervaci nejde uložit' ? (errorCount > 0 ? { ...formError, title: `Rezervaci nejde uložit, opravte ${errorCount} ${errorCount === 1 ? 'pole' : errorCount < 5 ? 'pole' : 'polí'}` } : null) : formError;
  const addable = catalogue.filter((p) => !lines.some((l) => l.productId === p.id));
  const saveButton = (
    <Button type="submit" icon="check" loading={saving}>
      {original ? 'Uložit změny' : 'Uložit rezervaci'}
    </Button>
  );

  return (
    <form className={styles.page} onSubmit={(e) => void submit(e)} noValidate>
      <PageHeader
        title={original ? `Upravit rezervaci ${original.number}` : 'Nová rezervace'}
        lead={original ? 'Zákazník s e-mailem dostane e-mail o změně.' : 'Zapište objednávku z telefonu. Uloží se rovnou jako potvrzená.'}
        actions={
          <>
            <ButtonLink to={original ? `/rezervace/${original.id}` : '/rezervace'} variant="secondary">
              Zrušit
            </ButtonLink>
            {saveButton}
          </>
        }
      />

      <div ref={summaryRef} tabIndex={-1} className={styles.summaryAnchor}>
        {shownError ? (
          <Alert tone={shownError.tone} title={shownError.title}>
            {shownError.message}
          </Alert>
        ) : null}
      </div>

      <div className={styles.grid}>
        <div className={styles.main}>
          <Card title="Zákazník">
            <div className={styles.row2}>
              <div className={styles.stack}>
                <Input
                  ref={phoneRef}
                  label="Telefon"
                  type="tel"
                  autoComplete="off"
                  inputMode="tel"
                  placeholder="602 118 940"
                  value={customer.phone}
                  error={fields['customer.phone']}
                  helper={known ? `Známý zákazník · ${known.reservations} ${plural(known.reservations, 'rezervace', 'rezervace', 'rezervací')}` : undefined}
                  onChange={(e) => {
                    setCustomer((c) => ({ ...c, phone: e.target.value }));
                    clear('customer.phone');
                  }}
                  onBlur={() => {
                    if (PHONE_RE.test(customer.phone.trim())) void lookup({ phone: customer.phone.trim() });
                  }}
                />
              </div>
              <Input
                label="Jméno a příjmení"
                autoComplete="off"
                value={customer.name}
                error={fields['customer.name']}
                onChange={(e) => {
                  setCustomer((c) => ({ ...c, name: e.target.value }));
                  clear('customer.name');
                }}
              />
            </div>
            <div className={styles.row2}>
              <Input
                label="E-mail (nepovinné)"
                type="email"
                autoComplete="off"
                helper="Pošleme na něj potvrzení."
                value={customer.email}
                error={fields['customer.email']}
                onChange={(e) => {
                  setCustomer((c) => ({ ...c, email: e.target.value }));
                  clear('customer.email', 'customer.phone');
                }}
                onBlur={() => {
                  if (!known && EMAIL_RE.test(customer.email.trim())) void lookup({ email: customer.email.trim() });
                }}
              />
              <Input label="Poznámka" value={note} maxLength={500} error={fields.note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </Card>

          <Card title="Vyzvednutí">
            <div className={styles.row2}>
              <Select
                label="Den"
                value={date}
                error={fields.date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setWindowId(null);
                }}
                options={dayOptions.map((d) => ({ value: d.value, label: d.label, disabled: d.closed && d.value !== original?.pickupDate }))}
              />
              <Select
                label="Čas"
                value={windowId === null ? '' : String(windowId)}
                error={fields.windowId ?? (windows.isError ? 'Časy se nepodařilo načíst.' : windows.data && windows.data.windows.length === 0 ? 'V tento den máte zavřeno.' : undefined)}
                disabled={!windows.data || windows.data.windows.length === 0}
                onChange={(e) => {
                  setWindowId(e.target.value ? Number(e.target.value) : null);
                  clear('windowId');
                }}
                options={[
                  { value: '', label: windows.isPending ? 'Načítáme…' : 'Vyberte čas' },
                  ...(windows.data?.windows ?? []).map((w) => ({
                    value: String(w.id),
                    label: `${windowLabel(w)} (${w.free > 0 || mine(w) ? `zbývá ${w.free} ${plural(w.free, 'místo', 'místa', 'míst')}` : 'plno'})`,
                  })),
                ]}
              />
            </div>
            {winFull ? (
              <Alert tone="warning" title="Tento čas je plný">
                Rezervaci přesto uložíte. Web ho dál ukazuje jako plný.
              </Alert>
            ) : null}
          </Card>

          <Card
            title="Položky"
            flush
            actions={
              <label className={styles.addProduct}>
                <Icon name="add" />
                <span>Přidat produkt</span>
                <select
                  aria-label="Přidat produkt"
                  value=""
                  disabled={!products.data}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (id) {
                      setLines((ls) => [...ls, { productId: id, qty: '1' }]);
                      clear('items');
                    }
                  }}
                >
                  <option value="">Přidat produkt</option>
                  {addable.map((p) => {
                    const left = leftFor(p);
                    const off = left === 0;
                    return (
                      <option key={p.id} value={p.id} disabled={off}>
                        {p.name} · {czk(p.priceCzk)} · {p.stock && !p.stock.baked ? 'tento den nepečeme' : left === null ? 'bez limitu' : left === 0 ? 'vyprodáno' : `zbývá ${left} ks`}
                      </option>
                    );
                  })}
                </select>
              </label>
            }
          >
            {products.isError && !products.data ? (
              <div className={styles.padded}>
                <Alert title="Produkty se nepodařilo načíst">
                  <Button variant="text" icon="refresh" onClick={() => void products.refetch()}>
                    Zkusit znovu
                  </Button>
                </Alert>
              </div>
            ) : lines.length === 0 ? (
              <p className={`${styles.padded} ${fields.items ? styles.fieldError : 't-muted'}`}>
                {fields.items ? <Icon name="error" size={16} /> : null}
                {fields.items ?? 'Zatím žádné položky. Přidejte produkt tlačítkem vpravo nahoře.'}
              </p>
            ) : (
              <table className={styles.lines}>
                <caption className="visually-hidden">Položky rezervace na {longDate(date)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Produkt</th>
                    <th scope="col">Zbývá na den</th>
                    <th scope="col">Množství</th>
                    <th scope="col" className={styles.num}>
                      Celkem
                    </th>
                    <th scope="col">
                      <span className="visually-hidden">Odebrat</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const p = byId.get(l.productId);
                    const left = p ? leftFor(p) : null;
                    const badge = p?.stock && !p.stock.baked && ownQty(l.productId) === 0 ? { tone: 'danger' as const, label: 'Tento den nepečeme' } : remainingBadge(left);
                    const err = fields[`qty.${l.productId}`];
                    return (
                      <tr key={l.productId}>
                        <td className="t-body-strong">{nameOf(l.productId)}</td>
                        <td>{products.isPending ? null : <Badge tone={badge.tone}>{badge.label}</Badge>}</td>
                        <td className={styles.qtyCell}>
                          <Input
                            label={`Množství: ${nameOf(l.productId)}`}
                            className={styles.qty}
                            unit="ks"
                            inputMode="numeric"
                            value={l.qty}
                            error={err}
                            onChange={(e) => {
                              const v = e.target.value.replace(/\D/g, '');
                              setLines((ls) => ls.map((x) => (x.productId === l.productId ? { ...x, qty: v } : x)));
                              clear(`qty.${l.productId}`);
                            }}
                            onBlur={() => {
                              const e2 = lineError(l);
                              if (e2) setFields((f) => ({ ...f, [`qty.${l.productId}`]: e2 }));
                            }}
                          />
                        </td>
                        <td className={styles.num}>{czk(qtyOf(l) * priceOf(l.productId))}</td>
                        <td className={styles.remove}>
                          <Button variant="text" icon="delete" aria-label={`Odebrat ${nameOf(l.productId)}`} onClick={() => setLines((ls) => ls.filter((x) => x.productId !== l.productId))}>
                            <span className="visually-hidden">Odebrat</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <aside className={styles.side} aria-label="Souhrn rezervace">
          <Card title="Souhrn">
            <dl className={styles.totals}>
              <div>
                <dt>Položek</dt>
                <dd>{pieces}&nbsp;ks</dd>
              </div>
              <div>
                <dt>Vyzvednutí</dt>
                <dd>{win ? `${shortDate(date)} · ${windowLabel(win)}` : shortDate(date)}</dd>
              </div>
              <div>
                <dt>Způsob</dt>
                <dd>Osobně</dd>
              </div>
            </dl>
            <div className={styles.totalRow}>
              <span className="t-section-title">Celkem</span>
              <span className="t-section-title">{czk(total)}</span>
            </div>
            <Button type="submit" icon="check" fullWidth loading={saving}>
              {original ? 'Uložit změny' : 'Uložit rezervaci'}
            </Button>
            {customer.email.trim() && EMAIL_RE.test(customer.email.trim()) ? <p className="t-small t-muted">Zákazník dostane e-mail s potvrzením.</p> : null}
          </Card>
        </aside>
      </div>
    </form>
  );
}
