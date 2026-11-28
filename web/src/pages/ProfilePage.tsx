import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useCancelMine, useReorder, useStartEdit } from '../account/actions';
import { auth, ME_KEY, updateMe, useFavourites, useMe, useMyPast, useMyUpcoming, type ProfilePatch } from '../account/api';
import { formatPhone, statusOf } from '../account/orderStatus';
import { loginPath } from '../account/returnTo';
import { ApiError } from '../api/client';
import { useDays, useSettings } from '../api/queries';
import type { Customer, MyReservation, MyReservationsResponse, Shop } from '../api/types';
import { useAddToCart } from '../cart/useAddToCart';
import { CancelDeadline } from '../components/CancelDeadline';
import { CancelDialog } from '../components/CancelDialog';
import { CatalogCard } from '../components/CatalogCard';
import { ProfileMenu, useLogout } from '../components/ProfileMenu';
import { dayAcc } from '../lib/czechDays';
import { formatCzk, formatDay, formatMoment, formatPieces, formatWindow } from '../lib/format';
import { usePageMeta } from '../lib/usePageMeta';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button, ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { Toast } from '../ui/Toast';
import { DeliveryStatus } from '../delivery/DeliveryStatus';
import { isDelivery } from '../delivery/model';
import styles from './ProfilePage.module.css';

const SNAPSHOT = 'bakery_my_upcoming_v1';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const photoMap = (data: MyReservationsResponse | undefined): Record<string, string> => (data && !Array.isArray(data.photos) ? data.photos : {});

/** Profil (W-M26–W-M28, W-D08); signed out → login and back. */
export function ProfilePage() {
  usePageMeta('Můj profil', { noindex: true });
  const me = useMe();
  if (me.isPending) return <ProfileSkeleton />;
  if (me.isError) {
    return (
      <div className={styles.page}>
        <div className={styles.main}>
          <Alert type="error" title="Profil se nepodařilo načíst">
            Zkontrolujte připojení a zkuste to znovu.
          </Alert>
          <Button variant="secondary" icon="refresh" loading={me.isFetching} onClick={() => void me.refetch()}>
            Zkusit znovu
          </Button>
        </div>
      </div>
    );
  }
  if (!me.data) return <Navigate to={loginPath('/ucet')} replace />;
  return <Profile customer={me.data} />;
}

/** Last good upcoming list in this tab: W-M28 shows it (with its time) when the API is down. */
function useUpcomingSnapshot(data: MyReservationsResponse | undefined, at: number) {
  useEffect(() => {
    if (!data) return;
    try {
      sessionStorage.setItem(SNAPSHOT, JSON.stringify({ data, at }));
    } catch {
      // storage blocked
    }
  }, [data, at]);
  return (): { data: MyReservationsResponse; at: number } | null => {
    try {
      const raw = sessionStorage.getItem(SNAPSHOT);
      return raw ? (JSON.parse(raw) as { data: MyReservationsResponse; at: number }) : null;
    } catch {
      return null;
    }
  };
}

function Profile({ customer }: { customer: Customer }) {
  const settings = useSettings();
  const shop = settings.data?.shop ?? null;
  const upcoming = useMyUpcoming(true);
  const [pastPage, setPastPage] = useState(1);
  const past = useMyPast(true, pastPage);
  const favourites = useFavourites(true);
  const readSnapshot = useUpcomingSnapshot(upcoming.data, upcoming.dataUpdatedAt);
  const edit = useStartEdit();
  const again = useReorder();
  const { cancel, busy: cancelling } = useCancelMine();
  const { logout, busy: loggingOut } = useLogout();
  const [dialogFor, setDialogFor] = useState<MyReservation | null>(null);
  const [cancelFailed, setCancelFailed] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const unavailable = upcoming.isError;
  const snapshot = unavailable ? (upcoming.data ? { data: upcoming.data, at: upcoming.dataUpdatedAt } : readSnapshot()) : null;
  const list = unavailable ? (snapshot?.data.reservations ?? []) : (upcoming.data?.reservations ?? []);
  const photos = photoMap(unavailable ? snapshot?.data : upcoming.data);

  const confirmCancel = async () => {
    if (!dialogFor) return;
    const r = dialogFor;
    const res = await cancel(r);
    setDialogFor(null);
    if (res.ok) {
      setCancelFailed(null);
      setToast(`Objednávka č. ${r.number} je zrušená. Potvrzení jsme vám poslali e-mailem.`);
    } else if (!res.reservation) {
      setCancelFailed(r.number);
    }
  };

  const contactLine = customer.phone ? `Rezervace a objednávky na číslo ${formatPhone(customer.phone)}` : `Rezervace a objednávky na e-mail ${customer.email}`;

  return (
    <div className={styles.page}>
      <ProfileMenu />
      <div className={styles.main}>
        <div className={styles.greeting}>
          <h1 className={styles.h1}>Dobrý den</h1>
          <p className={styles.small}>{contactLine}</p>
        </div>
        {!customer.emailVerified ? <VerifyBanner email={customer.email} /> : null}

        <section id="objednavky" className={styles.section} aria-labelledby="nadchazejici-h">
          {upcoming.isPending ? (
            <>
              <h2 id="nadchazejici-h" className={styles.h2}>
                Nadcházející
              </h2>
              <div className={styles.cards} aria-busy="true" aria-label="Načítáme objednávky">
                <span className={styles.skelCard} />
                <span className={styles.skelCard} />
              </div>
            </>
          ) : unavailable ? (
            <>
              <h2 id="nadchazejici-h" className="visually-hidden">
                Nadcházející
              </h2>
              <Alert type="error" title="Rezervace jsou dočasně nedostupné">
                {`${snapshot ? `Stav objednávek ukazujeme z ${new Date(snapshot.at).toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' })}. ` : ''}Nové rezervace a změny teď přijímáme na telefonu ${shop?.phone ?? ''}.`}
              </Alert>
              {list.length > 0 ? (
                <div className={styles.cards}>
                  {list.map((r) => (
                    <OrderCard key={r.number} reservation={r} photos={photos} shop={shop} readOnly />
                  ))}
                </div>
              ) : null}
              {shop ? (
                <ButtonLink to={shop.phoneHref} variant="secondary" icon="call" fullWidth="mobile">
                  {`Zavolat ${shop.phone}`}
                </ButtonLink>
              ) : null}
              <Button variant="ghost" icon="refresh" loading={upcoming.isFetching} onClick={() => void upcoming.refetch()}>
                Zkusit znovu
              </Button>
            </>
          ) : list.length === 0 ? (
            <>
              <h2 id="nadchazejici-h" className="visually-hidden">
                Nadcházející
              </h2>
              <EmptyCard />
            </>
          ) : (
            <>
              <h2 id="nadchazejici-h" className={styles.h2}>
                Nadcházející
              </h2>
              <div className={styles.cards}>
                {list.map((r) => (
                  <OrderCard
                    key={r.number}
                    reservation={r}
                    photos={photos}
                    shop={shop}
                    editing={edit.busy === r.number}
                    error={edit.error?.number === r.number ? edit.error.message : cancelFailed === r.number ? 'Objednávku se nepodařilo zrušit. Pořád platí. Zkuste to znovu, nebo nám zavolejte.' : null}
                    onEdit={() => void edit.start(r, photos)}
                    onCancel={() => {
                      setCancelFailed(null);
                      setDialogFor(r);
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </section>

        <PastSection past={past} page={pastPage} setPage={setPastPage} readOnly={unavailable} again={again} />

        {favourites.data && favourites.data.products.length > 0 ? <Favourites date={favourites.data.date} products={favourites.data.products} /> : null}

        <ContactSection customer={customer} readOnly={unavailable} onSaved={() => setToast('Uloženo')} />

        <div className="only-mobile">
          <Button variant="ghost" fullWidth loading={loggingOut} onClick={() => void logout()}>
            Odhlásit se
          </Button>
        </div>
      </div>
      {dialogFor ? (
        <CancelDialog open reservation={dialogFor} address={shop?.address ?? ''} busy={cancelling} onConfirm={() => void confirmCancel()} onClose={() => setDialogFor(null)} />
      ) : null}
      {toast ? (
        <div className={styles.toastArea}>
          <Toast message={toast} onClose={() => setToast(null)} />
        </div>
      ) : null}
    </div>
  );
}

function VerifyBanner({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const resend = async () => {
    setState('sending');
    try {
      await auth.resendVerification();
      setState('sent');
    } catch {
      setState('error');
    }
  };
  return (
    <div className={styles.banner}>
      <Alert type={state === 'error' ? 'error' : 'info'} title={state === 'sent' ? 'Poslali jsme nový odkaz' : 'Potvrďte prosím e-mail'}>
        {state === 'sent'
          ? `Podívejte se do schránky ${email}. Odkaz platí 24 hodin.`
          : state === 'error'
            ? 'Odkaz se nepodařilo poslat. Zkuste to prosím znovu.'
            : `Na ${email} jsme poslali odkaz. Rezervovat můžete i bez potvrzení.`}
      </Alert>
      {state !== 'sent' ? (
        <button type="button" className={styles.link} onClick={() => void resend()} disabled={state === 'sending'}>
          {state === 'sending' ? 'Posíláme…' : 'Poslat odkaz znovu'}
        </button>
      ) : null}
    </div>
  );
}

function EmptyCard() {
  const days = useDays();
  const first = days.data?.firstBookable;
  return (
    <div className={styles.empty}>
      <h3 className={styles.h3}>Zatím tu nic není</h3>
      <p className={styles.muted}>Až si něco zarezervujete, uvidíte tu stav objednávky a do kdy ji můžete změnit.</p>
      <ButtonLink to={first ? `/nabidka?den=${first}` : '/nabidka'} fullWidth="mobile">
        {first ? `Vybrat pečivo na ${dayAcc(first, false)}` : 'Vybrat pečivo'}
      </ButtonLink>
    </div>
  );
}

type CardProps = {
  reservation: MyReservation;
  photos: Record<string, string>;
  shop: Shop | null;
  /** W-M28: no actions, no detail link, two «call us» lines. */
  readOnly?: boolean;
  editing?: boolean;
  error?: string | null;
  onEdit?: () => void;
  onCancel?: () => void;
};

/** Order card «objednavka 2481» (W-M26 / W-D08). */
export function OrderCard({ reservation: r, photos, shop, readOnly = false, editing = false, error = null, onEdit, onCancel }: CardProps) {
  const status = statusOf(r);
  const delivery = isDelivery(r);
  // From «Na cestě» on there is nothing to change any more (05 §2).
  const active = (r.status === 'new' || r.status === 'confirmed') && !(delivery && (r.delivery.stage === 'on_the_way' || r.delivery.stage === 'delivered'));
  const thumbs = r.items.slice(0, r.items.length > 4 ? 4 : r.items.length);
  const more = r.items.length - thumbs.length;
  return (
    <article className={styles.card} aria-labelledby={`card-${r.number}`}>
      <div className={styles.cardTop}>
        <div className={styles.cardText}>
          <h3 id={`card-${r.number}`} className={styles.strong}>{`${capital(formatDay(r.pickupDate))} · ${formatWindow(r.window.start, r.window.end)}`}</h3>
          <p className={styles.small}>
            {delivery ? `Doručení na ${r.delivery.address.street} · č. ${r.number} · ${formatCzk(r.delivery.payableCzk)}` : `Vyzvednutí · č. ${r.number} · ${formatPieces(r.pieces)} · ${formatCzk(r.totalCzk)}`}
          </p>
        </div>
        <Badge type={status.type}>{status.label}</Badge>
      </div>
      <ul className={styles.thumbs} aria-label={r.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}>
        {thumbs.map((i) => (
          <li key={i.productId} className={styles.thumb}>
            {photos[String(i.productId)] ? <img src={photos[String(i.productId)]} alt="" width={40} height={40} loading="lazy" decoding="async" /> : null}
          </li>
        ))}
        {more > 0 ? <li className={`${styles.thumb} ${styles.more}`} aria-hidden="true">{`+${more}`}</li> : null}
      </ul>
      <DeliveryStatus reservation={r} className={styles.small} />
      {readOnly ? (
        <>
          {active && r.editState === 'allowed' && r.editUntil ? <p className={styles.small}>{`Upravit nebo zrušit můžete do ${formatMoment(r.editUntil)}.`}</p> : null}
          {active ? <p className={styles.small}>Změnit teď nejde. Zavolejte nám, upravíme to za vás.</p> : null}
        </>
      ) : (
        <>
          {active && shop ? (
            <CancelDeadline cancelUntil={r.cancelUntil} passed={r.cancelState !== 'allowed'} phone={shop.phone} phoneHref={shop.phoneHref} prefix={delivery ? 'Doručení zrušíte sami do' : undefined} />
          ) : null}
          {error ? <Alert type="error" title={error} /> : null}
          {active && r.editState === 'allowed' ? (
            <div className={styles.actions}>
              <Button variant="secondary" size="M" loading={editing} onClick={onEdit}>
                Upravit
              </Button>
              <Button variant="ghost" size="M" onClick={onCancel} aria-haspopup="dialog">
                Zrušit objednávku
              </Button>
            </div>
          ) : active && delivery && r.cancelState === 'allowed' ? (
            <div className={styles.actions}>
              <Button variant="ghost" size="M" onClick={onCancel} aria-haspopup="dialog">
                Zrušit objednávku
              </Button>
            </div>
          ) : null}
          <Link to={`/ucet/objednavky/${r.number}`} className={styles.link}>
            Detail objednávky <Icon name="chevron_right" size={20} />
          </Link>
        </>
      )}
    </article>
  );
}

function PastSection({ past, page, setPage, readOnly, again }: { past: ReturnType<typeof useMyPast>; page: number; setPage: (p: number) => void; readOnly: boolean; again: ReturnType<typeof useReorder> }) {
  const data = past.data;
  if (!data || data.reservations.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="minule-h">
      <h2 id="minule-h" className={styles.h2}>
        Minulé
      </h2>
      <ul className={styles.rows} aria-busy={past.isFetching || undefined}>
        {data.reservations.map((r) => {
          const status = statusOf(r);
          return (
            <li key={r.number} className={styles.row}>
              <Link to={`/ucet/objednavky/${r.number}`} className={styles.rowText}>
                <span className={styles.rowHead}>
                  <span className={styles.strong}>{capital(formatDay(r.pickupDate))}</span>
                  <Badge type={status.type}>{status.label}</Badge>
                </span>
                <span className={styles.small}>{`č. ${r.number} · ${formatPieces(r.pieces)} · ${formatCzk(r.totalCzk)}`}</span>
              </Link>
              {readOnly ? null : (
                <Button variant="secondary" size="M" icon="refresh" loading={again.busy === r.number} onClick={() => void again.run(r.number)}>
                  Objednat znovu
                </Button>
              )}
              {again.error?.number === r.number ? (
                <p className={styles.rowError} role="alert">
                  {again.error.message}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {data.paging && (data.paging.hasMore || page > 1) ? (
        <div className={styles.pager}>
          {page > 1 ? (
            <button type="button" className={styles.link} onClick={() => setPage(page - 1)}>
              <Icon name="arrow_back" size={20} /> Novější objednávky
            </button>
          ) : null}
          {data.paging.hasMore ? (
            <button type="button" className={styles.link} onClick={() => setPage(page + 1)}>
              Starší objednávky <Icon name="arrow_forward" size={20} />
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Favourites({ date, products }: { date: string; products: NonNullable<ReturnType<typeof useFavourites>['data']>['products'] }) {
  const add = useAddToCart();
  return (
    <section id="oblibene" className={styles.section} aria-labelledby="oblibene-h">
      <h2 id="oblibene-h" className={styles.h2}>
        Oblíbené
      </h2>
      <div className={styles.favourites}>
        {products.map((p) => (
          <CatalogCard key={p.id} product={{ ...p, featured: false }} date={date} add={add} />
        ))}
      </div>
    </section>
  );
}

type Field = 'name' | 'phone' | 'address';

function ContactSection({ customer, readOnly, onSaved }: { customer: Customer; readOnly: boolean; onSaved: () => void }) {
  const [open, setOpen] = useState<Field | null>(null);
  const a = customer.address;
  // «Adresa pro doručení» only while the bakery delivers (or the customer already has one saved).
  const delivery = Boolean(useSettings().data?.delivery?.enabled) || a !== null;
  return (
    <section id="kontakt" className={styles.section} aria-labelledby="kontakt-h">
      <h2 id="kontakt-h" className={styles.h2}>
        Kontakt a adresa
      </h2>
      <ul className={styles.rows}>
        <EditableRow field="name" label="Jméno" value={customer.name} customer={customer} open={open} setOpen={setOpen} readOnly={readOnly} onSaved={onSaved} />
        <EditableRow field="phone" label="Telefon" value={customer.phone ? formatPhone(customer.phone) : null} customer={customer} open={open} setOpen={setOpen} readOnly={readOnly} onSaved={onSaved} />
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.small}>E-mail</span>
            <span className={styles.body}>{customer.email}</span>
          </span>
        </li>
        {delivery ? (
          <EditableRow
            field="address"
            label="Adresa pro doručení"
            value={a ? [a.street, a.city, a.note].filter(Boolean).join(', ') : null}
            customer={customer}
            open={open}
            setOpen={setOpen}
            readOnly={readOnly}
            onSaved={onSaved}
          />
        ) : null}
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.small}>Heslo</span>
            <span className={styles.body}>••••••••</span>
          </span>
          {readOnly ? null : (
            <Link to="/zapomenute-heslo" state={{ email: customer.email }} className={styles.editBtn} aria-label="Změnit heslo">
              <Icon name="edit" size={20} />
            </Link>
          )}
        </li>
      </ul>
    </section>
  );
}

type RowProps = { field: Field; label: string; value: string | null; customer: Customer; open: Field | null; setOpen: (f: Field | null) => void; readOnly: boolean; onSaved: () => void };

/** Inline edit (Bragi's proposal): the row turns into its Input + «Uložit» / «Zrušit». */
export function EditableRow({ field, label, value, customer, open, setOpen, readOnly, onSaved }: RowProps) {
  const queryClient = useQueryClient();
  const editing = open === field;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  const begin = () => {
    const a = customer.address;
    setDraft(field === 'name' ? { name: customer.name } : field === 'phone' ? { phone: customer.phone ? formatPhone(customer.phone) : '' } : { street: a?.street ?? '', city: a?.city ?? '', postcode: a?.postcode ?? '', note: a?.note ?? '' });
    setErrors({});
    setProblem(null);
    setOpen(field);
  };
  const close = () => {
    setOpen(null);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const body: ProfilePatch =
      field === 'name'
        ? { name: draft.name?.trim() ?? '' }
        : field === 'phone'
          ? { phone: draft.phone?.trim() ? draft.phone.trim() : null }
          : { address: draft.street?.trim() || draft.city?.trim() || draft.postcode?.trim() ? { street: draft.street?.trim() ?? '', city: draft.city?.trim() ?? '', postcode: draft.postcode?.trim() ?? '', note: draft.note?.trim() || null } : null };
    setSaving(true);
    setProblem(null);
    try {
      const { customer: next } = await updateMe(body);
      queryClient.setQueryData(ME_KEY, next);
      close();
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        setErrors(Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k.replace('address.', ''), v])));
      } else {
        setProblem(err instanceof ApiError && err.status > 0 && err.status < 500 ? err.message : 'Uložit se nepodařilo. Zkuste to prosím znovu.');
      }
    } finally {
      setSaving(false);
    }
  };
  const input = (key: string, inputLabel: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Input
      label={inputLabel}
      value={draft[key] ?? ''}
      error={errors[key]}
      readOnly={saving}
      onChange={(e) => {
        setDraft({ ...draft, [key]: e.target.value });
        if (errors[key]) setErrors({ ...errors, [key]: '' });
      }}
      {...extra}
    />
  );

  if (editing) {
    return (
      <li className={styles.rowEdit}>
        <form onSubmit={(e) => void save(e)} noValidate className={styles.editForm}>
          {field === 'name' ? input('name', label, { autoComplete: 'name', autoFocus: true }) : null}
          {field === 'phone' ? input('phone', label, { type: 'tel', inputMode: 'tel', autoComplete: 'tel', placeholder: 'např. 777 123 456', autoFocus: true }) : null}
          {field === 'address' ? (
            <>
              {input('street', 'Ulice a číslo', { autoComplete: 'street-address', autoFocus: true })}
              {input('city', 'Město', { autoComplete: 'address-level2' })}
              {input('postcode', 'PSČ', { autoComplete: 'postal-code', inputMode: 'numeric' })}
              {input('note', 'Poznámka pro řidiče (nepovinné)')}
            </>
          ) : null}
          {problem ? <Alert type="error" title={problem} /> : null}
          <div className={styles.actions}>
            <Button type="submit" size="M" loading={saving}>
              Uložit
            </Button>
            <Button variant="ghost" size="M" disabled={saving} onClick={close}>
              Zrušit
            </Button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li className={styles.row}>
      <span className={styles.rowText}>
        <span className={styles.small}>{label}</span>
        <span className={value ? styles.body : `${styles.body} ${styles.muted}`}>{value ?? 'Nevyplněno'}</span>
      </span>
      {readOnly ? null : (
        <button ref={editButton} type="button" className={styles.editBtn} aria-label={`Upravit ${label.toLowerCase()}`} onClick={begin}>
          <Icon name="edit" size={20} />
        </button>
      )}
    </li>
  );
}

function ProfileSkeleton() {
  return (
    <div className={styles.page} aria-busy="true" aria-label="Načítáme profil">
      <div className={styles.main}>
        <span className={styles.skelTitle} />
        <span className={styles.skelLine} />
        <div className={styles.cards}>
          <span className={styles.skelCard} />
          <span className={styles.skelCard} />
        </div>
      </div>
    </div>
  );
}
