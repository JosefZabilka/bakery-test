import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useMe } from '../account/api';
import { loginPath } from '../account/returnTo';
import type { Customer } from '../api/types';
import { useCartCheck, useDayWindows, useDays, useSettings } from '../api/queries';
import type { Shop } from '../api/types';
import { cart, cartItems, cartPieces, cartTotal, useCart } from '../cart/cart';
import { useChangeDay } from '../cart/useChangeDay';
import { AddressSection, DeliveryRequestNote, DeliverySlots, DeliveryTotal, FulfilmentChoice, METER_ID, useChosenSlot, useDeliveryForm, useFulfilment, type DeliveryForm } from '../checkout/DeliveryStep';
import { contactDraft, deliveryDraft } from '../checkout/session';
import { DeliveryMeter } from '../delivery/DeliveryMeter';
import { useDeliveryAreas } from '../delivery/api';
import { addressLine, deliveryCancelUntil, feeFor, offersDelivery } from '../delivery/model';
import { useSubmitReservation, type SubmitProblem } from '../checkout/useSubmit';
import { errorSummaryTitle, validateContact, validateField, type Contact, type ContactErrors } from '../checkout/validate';
import { CancelDeadline } from '../components/CancelDeadline';
import { CartChanges } from '../components/CartChanges';
import { DayTabs } from '../components/DayTabs';
import { EditBanner } from '../components/EditBanner';
import { StepHeader } from '../components/StepHeader';
import { dayAcc, dayAdj, onDay } from '../lib/czechDays';
import { formatCzk, formatDay, formatPieces, formatTime, formatWindow } from '../lib/format';
import { DESKTOP, useMediaQuery } from '../lib/useMediaQuery';
import { usePageMeta } from '../lib/usePageMeta';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { TimeSlot } from '../ui/TimeSlot';
import { offerDays } from './OfferPage';
import styles from './CheckoutPage.module.css';

type Step = 'pickup' | 'contact';

/** Mobile: Převzetí (W-M09/W-M11) and Kontakt (WA-M16, W-M12–W-M15) as steps 2 and 3. Desktop: one page W-D04. */
export function CheckoutPage({ step }: { step: Step }) {
  const f = useFulfilment();
  usePageMeta(step === 'pickup' ? (f.state === 'hidden' ? 'Vyzvednutí' : 'Převzetí') : 'Kontakt', {
    noindex: true,
    description: step === 'pickup' ? 'Vyberte, kdy si rezervaci v pekárně U Lípy vyzvednete.' : 'Zadejte kontakt a potvrďte rezervaci k vyzvednutí v pekárně U Lípy.',
  });
  const desktop = useMediaQuery(DESKTOP);
  const state = useCart();
  if (state.lines.length === 0) return <Navigate to="/kosik" replace />;
  if (desktop) return <DesktopCheckout />;
  if (step === 'contact') {
    // A delivery cart waits for the rules before deciding (reload of /kontakt).
    if (state.fulfilment === 'delivery' && f.loading) return null;
    const ready = f.delivery ? Boolean(state.slotId) && deliveryDraft.get() !== null : state.windowId !== null;
    if (!ready || state.editing) return <Navigate to="/vyzvednuti" replace />;
  }
  return step === 'pickup' ? <PickupStep /> : <ContactStep />;
}

function useShop(): Shop | null {
  return useSettings().data?.shop ?? null;
}

/** Selected read-only pickup card (delivery option hidden in phase 1). */
function PickupCard({ shop }: { shop: Shop | null }) {
  return (
    <div className={styles.option}>
      <span className={styles.radio} aria-hidden="true" />
      <span className={styles.optionText}>
        <span className={styles.strong}>Vyzvednu v pekárně</span>
        <span className={styles.small}>{shop ? `${shop.address} · zdarma` : 'zdarma'}</span>
      </span>
    </div>
  );
}

/** Day tabs; changing the day re-checks the cart on the server (pickup and delivery alike). */
function DaySection({ desktop, title, label }: { desktop: boolean; title: string; label: string }) {
  const state = useCart();
  const days = useDays();
  const { changeDay, changes, error } = useChangeDay();
  const tabs = useMemo(() => offerDays(days.data?.days ?? []).filter((d) => d.bookable), [days.data]);
  const date = state.date;

  // The cart's day may have passed the cutoff meanwhile: move to the first bookable day.
  useEffect(() => {
    if (days.data && tabs.length > 0 && !tabs.some((d) => d.date === date)) void changeDay(tabs[0]!.date);
  }, [days.data, tabs, date, changeDay]);

  const H = desktop ? 'h2' : 'h3';
  return (
    <section className={styles.section} aria-labelledby="den-h">
      <H id="den-h" className={desktop ? styles.h3l : styles.h3}>
        {title}
      </H>
      {tabs.length > 0 ? <DayTabs days={tabs} selected={date} onSelect={(d) => void changeDay(d)} label={label} /> : null}
      {changes ? <CartChanges date={changes.date} lines={changes.lines} /> : null}
      {error ? <Alert type="error" title={error} /> : null}
    </section>
  );
}

/** Day tabs + pickup windows. */
function WhenSection({ desktop }: { desktop: boolean }) {
  const state = useCart();
  const days = useDays();
  const settings = useSettings();
  const { changeDay } = useChangeDay();
  const tabs = useMemo(() => offerDays(days.data?.days ?? []).filter((d) => d.bookable), [days.data]);
  const date = state.date;
  const windows = useDayWindows(date, state.editing?.number ?? null, cartItems(state));
  const hours = settings.data?.openingHours.find((h) => h.weekday === tabs.find((d) => d.date === date)?.weekday);

  // A window that is full now (or gone) can't stay selected.
  useEffect(() => {
    if (!windows.data || state.windowId === null) return;
    const w = windows.data.windows.find((x) => x.id === state.windowId);
    if (!w || w.state === 'full') cart.setWindow(null);
  }, [windows.data, state.windowId]);

  return (
    <>
      <DaySection desktop={desktop} title={desktop ? '2\u00a0\u00a0Kdy' : 'Den'} label="Den vyzvednutí" />
      <section className={styles.section} aria-labelledby="cas-h">
        {!desktop ? (
          <h3 id="cas-h" className={styles.h3}>
            {windows.data?.allFull && date ? `Čas vyzvednutí – ${formatDay(date)}` : 'Čas vyzvednutí'}
          </h3>
        ) : (
          <h3 id="cas-h" className="visually-hidden">
            Čas vyzvednutí
          </h3>
        )}
        {date && hours && !windows.data?.allFull ? <p className={styles.small}>{`${capital(onDay(date))} máme otevřeno ${formatTime(hours.open)}–${formatTime(hours.close)}.`}</p> : null}
        {windows.isError && !windows.data ? (
          <Alert type="error" title="Časy vyzvednutí se nepodařilo načíst">
            <button type="button" className={styles.inlineLink} onClick={() => void windows.refetch()}>
              Zkusit znovu
            </button>
          </Alert>
        ) : null}
        {windows.data?.allFull && date ? (
          <Alert type="warning" title={`Na ${dayAcc(date, false)} jsou všechny časy plné`}>
            {windows.data.nextFreeDay
              ? `Nejbližší volný čas je ${onDay(windows.data.nextFreeDay, true)}. Košík pak zkontrolujeme podle ${dayAdj(windows.data.nextFreeDay)} nabídky.`
              : 'Zavolejte nám, domluvíme se.'}
          </Alert>
        ) : null}
        {windows.isPending ? (
          <div className={styles.slots} aria-busy="true" aria-label="Načítáme časy">
            {[0, 1, 2].map((i) => (
              <span key={i} className={styles.slotSkeleton} />
            ))}
          </div>
        ) : windows.data ? (
          <div className={styles.slots} role="radiogroup" aria-labelledby="cas-h">
            {windows.data.windows.map((w) => (
              <TimeSlot
                key={w.id}
                name="window"
                value={String(w.id)}
                label={formatWindow(w.start, w.end)}
                state={w.state === 'full' ? 'full' : state.windowId === w.id ? 'selected' : 'free'}
                onSelect={() => cart.setWindow(w.id)}
              />
            ))}
          </div>
        ) : null}
        {windows.data?.allFull && windows.data.nextFreeDay ? (
          <Button variant="secondary" fullWidth={!desktop} onClick={() => void changeDay(windows.data!.nextFreeDay!)}>
            {`Přejít na ${dayAcc(windows.data.nextFreeDay)}`}
          </Button>
        ) : null}
      </section>
    </>
  );
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Delivery chosen (W-M10): «Kam vezeme», day + slots, the request note (and the total on mobile). */
function DeliveryBlocks({ form, desktop }: { form: DeliveryForm; desktop: boolean }) {
  const f = useFulfilment();
  if (!f.rules) return null;
  return (
    <>
      <AddressSection form={form} desktop={desktop} />
      <DaySection desktop={desktop} title={desktop ? '3\u00a0\u00a0Kdy to má být u vás' : 'Den'} label="Den doručení" />
      <DeliverySlots form={form} desktop={desktop} rules={f.rules} />
      <div className={desktop ? undefined : styles.block}>
        <DeliveryRequestNote rules={f.rules} />
      </div>
      {desktop ? null : <DeliveryTotal rules={f.rules} />}
    </>
  );
}

function PickupStep() {
  const navigate = useNavigate();
  const state = useCart();
  const shop = useShop();
  const f = useFulfilment();
  const form = useDeliveryForm();
  const [checking, setChecking] = useState(false);
  const message = (useLocation().state as { message?: string } | null)?.message;
  if (state.editing) return <EditPickupStep />;
  const next = async () => {
    if (!f.delivery) return navigate('/kontakt');
    setChecking(true);
    const ok = await form.validate();
    setChecking(false);
    if (ok) void navigate('/kontakt');
  };
  return (
    <div className={styles.narrow}>
      <StepHeader step={2} backTo="/kosik" />
      {message ? (
        <div className={styles.block}>
          <Alert type="warning" title={message} />
        </div>
      ) : null}
      <section className={styles.section} aria-labelledby="zpusob-h">
        <h2 id="zpusob-h" className={styles.h3}>
          Jak si pečivo převezmete?
        </h2>
        <FulfilmentChoice shop={shop} desktop={false} fallback={<PickupCard shop={shop} />} />
        <DeliveryMeter subtotal={f.subtotal} id={METER_ID} />
      </section>
      {f.delivery ? <DeliveryBlocks form={form} desktop={false} /> : <WhenSection desktop={false} />}
      <div className={styles.actions}>
        <Button fullWidth disabled={!f.delivery && state.windowId === null} loading={checking} onClick={() => void next()}>
          Pokračovat na kontakt
        </Button>
      </div>
    </div>
  );
}

/** Contact form state with blur validation (W-M12); server field errors are merged in. */
function useContactForm(serverErrors: ContactErrors) {
  const [contact, setContact] = useState<Contact>(() => contactDraft.get());
  const [errors, setErrors] = useState<ContactErrors>({});
  // Signed-in customer: empty fields take the account's name, e-mail and phone (still editable, this order only).
  const me = useMe().data ?? null;
  const [prefilledFor, setPrefilledFor] = useState<number | null>(null);
  if (me && prefilledFor !== me.id) {
    setPrefilledFor(me.id);
    setContact((c) => prefill(c, me));
  }
  const [summary, setSummary] = useState(false);
  // Server field errors (422) join the form's own, adjusted during render.
  const [seenServer, setSeenServer] = useState(serverErrors);
  if (serverErrors !== seenServer) {
    setSeenServer(serverErrors);
    if (Object.keys(serverErrors).length) {
      setErrors((e) => ({ ...e, ...serverErrors }));
      setSummary(true);
    }
  }
  const field = (name: keyof Contact) => ({
    name,
    value: contact[name],
    error: errors[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = { ...contact, [name]: e.target.value };
      setContact(next);
      contactDraft.set(next);
      if (errors[name]) setErrors({ ...errors, [name]: validateField(name, e.target.value) });
    },
    onBlur: () => {
      if (contact[name].trim() !== '' || errors[name]) setErrors((x) => ({ ...x, [name]: validateField(name, contact[name]) }));
    },
  });
  const check = (): boolean => {
    const found = validateContact(contact);
    setErrors(found);
    setSummary(Object.keys(found).length > 0);
    return Object.keys(found).length === 0;
  };
  const count = Object.values(errors).filter(Boolean).length;
  return { contact, field, check, errorCount: summary ? count : 0 };
}

function ProblemAlert({ problem, shop }: { problem: SubmitProblem; shop: Shop | null }) {
  if (problem.kind === 'network') {
    return (
      <Alert type="error" title="Rezervaci se nepodařilo odeslat">
        Spojení se přerušilo. Všechno, co jste vyplnili, zůstalo. Zkuste to znovu{shop ? <>, nebo zavolejte <a href={shop.phoneHref}>{shop.phone}</a></> : null}.
      </Alert>
    );
  }
  if (problem.kind === 'stock') {
    return <StockConflict problem={problem} />;
  }
  return <Alert type={problem.kind === 'window_full' ? 'warning' : 'error'} title={problem.message} />;
}

/** W-M15: the server lowered the cart. Names and numbers come from its answer. */
function StockConflict({ problem }: { problem: Extract<SubmitProblem, { kind: 'stock' }> }) {
  const first = problem.lines[0];
  const title = problem.lines.length === 1 && first ? `${first.name}: mezitím došlo` : 'Některé pečivo mezitím došlo';
  return (
    <Alert type="warning" title={title}>
      <ul className={styles.alertList}>
        {problem.lines.map((l) =>
          l.qty > 0 ? (
            <li key={l.productId}>{`${l.name}: zbylo jen ${formatPieces(l.qty)}, místo ${l.requested} jsme do košíku dali ${l.qty}.`}</li>
          ) : (
            <li key={l.productId}>{`${l.name}: z košíku jsme ho odebrali.`}</li>
          ),
        )}
      </ul>
      {`Nový součet je ${formatCzk(problem.totalCzk)}. Zkontrolujte ho a odešlete znovu.`}
    </Alert>
  );
}

function ContactFields({ form, disabled }: { form: ReturnType<typeof useContactForm>; disabled: boolean }) {
  return (
    <div className={styles.fields}>
      <Input label="Jméno a příjmení" autoComplete="name" required disabled={disabled} {...form.field('name')} />
      <Input label="E-mail" type="email" autoComplete="email" required disabled={disabled} helper="Pošleme na něj potvrzení a zprávu, až bude pečivo připravené." {...form.field('email')} />
      <Input label="Telefon (nepovinné)" type="tel" inputMode="tel" autoComplete="tel" placeholder="Např. 777 123 456" disabled={disabled} helper="Zavoláme jen, když se s objednávkou něco změní." {...form.field('phone')} />
      <Input label="Poznámka (nepovinné)" placeholder="Např. chléb nakrájet" maxLength={500} disabled={disabled} {...form.field('note')} />
    </div>
  );
}

function ErrorSummary({ count, summaryRef }: { count: number; summaryRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={summaryRef} tabIndex={-1} className={styles.focusTarget}>
      <Alert type="error" title={errorSummaryTitle(count)}>
        Jméno a e-mail potřebujeme, abychom vám mohli poslat potvrzení rezervace.
      </Alert>
    </div>
  );
}

/** `asDelivery` + `validateDelivery`: the desktop page checks «Kam vezeme» and the slot on submit too. */
function useSubmitFlow(opts: { asDelivery?: boolean; validateDelivery?: () => Promise<boolean> } = {}) {
  const sub = useSubmitReservation();
  const form = useContactForm(sub.serverErrors);
  const summaryRef = useRef<HTMLDivElement>(null);
  const problemRef = useRef<HTMLDivElement>(null);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (sub.sending) return;
    const contactOk = Boolean(cart.get().editing) || form.check();
    void (async () => {
      const deliveryOk = opts.asDelivery && opts.validateDelivery ? await opts.validateDelivery() : true;
      // «Kam vezeme» and the slot sit above the contact fields: their check already focused the first problem.
      if (!deliveryOk) return;
      if (!contactOk) {
        requestAnimationFrame(() => summaryRef.current?.focus());
        return;
      }
      void sub.submit(form.contact, Boolean(opts.asDelivery));
    })();
  };
  useEffect(() => {
    if (sub.problem) problemRef.current?.focus();
  }, [sub.problem]);
  return { sub, form, summaryRef, problemRef, onSubmit };
}

function submitLabel(problem: SubmitProblem | null, editing = false, delivery = false): { label: string; icon?: 'refresh' } {
  if (editing) return problem?.kind === 'network' ? { label: 'Zkusit uložit znovu', icon: 'refresh' } : { label: 'Uložit změny' };
  if (problem?.kind === 'network') return { label: 'Zkusit odeslat znovu', icon: 'refresh' };
  if (problem?.kind === 'stock') return { label: 'Odeslat s upraveným košíkem' };
  return { label: delivery ? 'Odeslat žádost o doručení' : 'Odeslat rezervaci' };
}

/** Rows «Doručení / Kam / Doprava» of a delivery summary (03 §5 proposal). */
function useDeliverySummary() {
  const state = useCart();
  const f = useFulfilment();
  const slot = useChosenSlot();
  const areas = useDeliveryAreas(f.delivery);
  const draft = deliveryDraft.get();
  const area = draft ? areas.data?.find((a) => a.id === draft.areaId) : undefined;
  const fee = f.rules ? feeFor(f.rules, f.subtotal) : 0;
  return {
    when: state.date ? `${formatDay(state.date)}${slot ? `, ${formatWindow(slot.start, slot.end)}` : ''}` : '–',
    // «Kounicova 42, Brno-Veveří»; before an area is picked «Vyberte obec» (muted).
    where: area && draft ? addressLine({ street: `${draft.street.trim()} ${draft.houseNumber.trim()}`.trim(), city: area.city, postcode: area.postcode }).replace(/^, /, '') : null,
    fee,
    feeText: fee === 0 ? 'zdarma' : formatCzk(fee),
    total: f.subtotal + fee,
  };
}

function ContactStep() {
  const state = useCart();
  const shop = useShop();
  const f = useFulfilment();
  const windows = useDayWindows(f.delivery ? null : state.date, state.editing?.number ?? null, cartItems(state));
  const navigate = useNavigate();
  const { sub, form, summaryRef, problemRef, onSubmit } = useSubmitFlow({ asDelivery: f.delivery });
  const w = windows.data?.windows.find((x) => x.id === state.windowId);
  const ds = useDeliverySummary();

  // Window / slot filled up meanwhile, or delivery not possible any more → back to step 2 with the message there.
  useEffect(() => {
    if (sub.problem?.kind === 'window_full' || sub.problem?.kind === 'delivery') navigate('/vyzvednuti', { state: { message: sub.problem.message } });
  }, [sub.problem, navigate]);

  const label = submitLabel(sub.problem, false, f.delivery);
  return (
    <form className={styles.narrow} onSubmit={onSubmit} noValidate aria-busy={sub.sending || undefined}>
      <StepHeader step={3} backTo="/vyzvednuti" />
      <div className={styles.form}>
        {form.errorCount > 0 ? <ErrorSummary count={form.errorCount} summaryRef={summaryRef} /> : null}
        {sub.problem ? (
          <div ref={problemRef} tabIndex={-1} className={styles.focusTarget}>
            <ProblemAlert problem={sub.problem} shop={shop} />
          </div>
        ) : null}
        <h2 className={styles.h3}>Komu pečivo připravíme?</h2>
        <AccountBox returnTo="/kontakt" />
        <ContactFields form={form} disabled={sub.sending} />
      </div>
      <div className={styles.summaryWrap}>
        {f.delivery ? (
          <dl className={styles.summary}>
            <div>
              <dt>Doručení</dt>
              <dd>{ds.when}</dd>
            </div>
            <div>
              <dt>Kam</dt>
              <dd className={ds.where ? undefined : styles.mutedValue}>{ds.where ?? 'Vyberte obec'}</dd>
            </div>
            <div>
              <dt>Doprava</dt>
              <dd>{ds.feeText}</dd>
            </div>
            <div>
              <dt>Celkem</dt>
              <dd>{`${formatPieces(cartPieces(state))} · ${formatCzk(ds.total)}`}</dd>
            </div>
          </dl>
        ) : (
          <dl className={styles.summary}>
            <div>
              <dt>Vyzvednutí</dt>
              <dd>{state.date ? `${formatDay(state.date)}${w ? `, ${formatWindow(w.start, w.end)}` : ''}` : ''}</dd>
            </div>
            <div>
              <dt>Kde</dt>
              <dd>{shop?.address}</dd>
            </div>
            <div>
              <dt>Celkem</dt>
              <dd>{`${formatPieces(cartPieces(state))} · ${formatCzk(cartTotal(state))}`}</dd>
            </div>
          </dl>
        )}
        <p className={styles.small}>
          Odesláním souhlasíte s <Link to="/obchodni-podminky">obchodními podmínkami</Link>. {f.state === 'hidden' ? 'Platíte až při vyzvednutí.' : 'Platíte až při převzetí.'}
        </p>
      </div>
      <div className={styles.actions}>
        <Button type="submit" fullWidth loading={sub.sending} icon={label.icon}>
          {sub.sending ? 'Odesíláme…' : label.label}
        </Button>
      </div>
    </form>
  );
}

function DesktopCheckout() {
  const state = useCart();
  const shop = useShop();
  const f = useFulfilment();
  const dform = useDeliveryForm();
  const windows = useDayWindows(f.delivery ? null : state.date, state.editing?.number ?? null, cartItems(state));
  const check = useCartCheck(state.date, cartItems(state), null, state.editing?.number ?? null);
  const { sub, form, summaryRef, problemRef, onSubmit } = useSubmitFlow({ asDelivery: f.delivery, validateDelivery: dform.validate });
  const w = windows.data?.windows.find((x) => x.id === state.windowId);
  const pickupUntil = check.data ? (check.data.selfCancelEnabled ? check.data.cancelUntil : null) : null;
  const cancelUntil = f.delivery && f.rules && state.date && pickupUntil !== null ? deliveryCancelUntil(f.rules, state.date, pickupUntil) : pickupUntil;
  const label = submitLabel(sub.problem, Boolean(state.editing), f.delivery);
  const ds = useDeliverySummary();
  const pay = offersDelivery(f.state) ? 'Platíte až při převzetí, hotově nebo kartou.' : 'Platíte až při vyzvednutí, hotově nebo kartou.';
  return (
    <form className={styles.desktop} onSubmit={onSubmit} noValidate aria-busy={sub.sending || undefined}>
      <div className={styles.formCol}>
        <Link to="/nabidka" className={styles.backLink}>
          <Icon name="arrow_back" size={20} /> Zpět do nabídky
        </Link>
        <h1 className={styles.h1}>{state.editing ? `Úprava objednávky č. ${state.editing.number}` : 'Dokončení rezervace'}</h1>
        <EditBanner />
        {form.errorCount > 0 ? <ErrorSummary count={form.errorCount} summaryRef={summaryRef} /> : null}
        {sub.problem ? (
          <div ref={problemRef} tabIndex={-1} className={styles.focusTarget}>
            <ProblemAlert problem={sub.problem} shop={shop} />
          </div>
        ) : null}
        <section className={styles.section} aria-labelledby="zpusob-d">
          <h2 id="zpusob-d" className={styles.h3l}>
            {'1\u00a0\u00a0Jak si pečivo převezmete?'}
          </h2>
          <FulfilmentChoice
            shop={shop}
            desktop
            fallback={
              <div className={styles.optionRow}>
                <PickupCard shop={shop} />
              </div>
            }
          />
        </section>
        {f.delivery ? <DeliveryBlocks form={dform} desktop /> : <WhenSection desktop />}
        <section className={styles.section} aria-labelledby="kontakt-d">
          <h2 id="kontakt-d" className={styles.h3l}>
            {state.editing ? '3\u00a0\u00a0Poznámka' : f.delivery ? '4\u00a0\u00a0Komu pečivo přivezeme?' : '3\u00a0\u00a0Komu pečivo připravíme?'}
          </h2>
          {state.editing ? (
            <EditNote disabled={sub.sending} />
          ) : (
            <>
              <AccountBox returnTo="/vyzvednuti" />
              <ContactFields form={form} disabled={sub.sending} />
            </>
          )}
        </section>
      </div>
      <aside className={styles.summaryCol} aria-label="Vaše rezervace">
        <div className={styles.card}>
          <h2 className={styles.h2}>Vaše rezervace</h2>
          <ul className={styles.itemRows}>
            {state.lines.map((l) => (
              <li key={l.productId}>
                <span>{`${l.qty}× ${l.name}`}</span>
                <span>{formatCzk(l.qty * l.unitPriceCzk)}</span>
              </li>
            ))}
          </ul>
          <Link to="/kosik" className={styles.editLink}>
            Upravit košík
          </Link>
          {state.editing ? null : <DeliveryMeter subtotal={f.subtotal} id={METER_ID} />}
          {f.delivery ? (
            <>
              <div className={styles.kv}>
                <span>Doručení</span>
                <strong>{ds.when}</strong>
              </div>
              <div className={styles.kv}>
                <span>Kam</span>
                <strong className={ds.where ? undefined : styles.mutedValue}>{ds.where ?? 'Vyberte obec'}</strong>
              </div>
              <div className={styles.kv}>
                <span>Doprava</span>
                <strong>{ds.feeText}</strong>
              </div>
            </>
          ) : (
            <>
              <div className={styles.kv}>
                <span>Vyzvednutí</span>
                <strong>{state.date ? `${formatDay(state.date)}${w ? `, ${formatWindow(w.start, w.end)}` : ''}` : '–'}</strong>
              </div>
              <div className={styles.kv}>
                <span>Kde</span>
                <strong>{shop?.address}</strong>
              </div>
            </>
          )}
          <div className={styles.totalRow + ' ' + styles.totalTop}>
            <span className={styles.strong}>Celkem · {formatPieces(cartPieces(state))}</span>
            <span className={styles.price}>{formatCzk(f.delivery ? ds.total : cartTotal(state))}</span>
          </div>
          <Button type="submit" fullWidth loading={sub.sending} disabled={!f.delivery && state.windowId === null} icon={label.icon}>
            {sub.sending ? (state.editing ? 'Ukládáme…' : 'Odesíláme…') : label.label}
          </Button>
          {!f.delivery && state.windowId === null ? <p className={styles.small}>Vyberte čas vyzvednutí.</p> : null}
          <p className={styles.small}>
            Odesláním souhlasíte s <Link to="/obchodni-podminky">obchodními podmínkami</Link>. {pay}
          </p>
          {shop && check.data ? (
            <CancelDeadline cancelUntil={cancelUntil} phone={shop.phone} phoneHref={shop.phoneHref} prefix={f.delivery ? 'Doručení zrušíte sami do' : undefined} />
          ) : null}
        </div>
      </aside>
    </form>
  );
}

/** Account fields fill only what the customer hasn't typed in this tab. */
export function prefill(c: Contact, me: Customer): Contact {
  return {
    ...c,
    name: c.name.trim() ? c.name : me.name,
    email: c.email.trim() ? c.email : me.email,
    phone: c.phone.trim() ? c.phone : (me.phone ?? ''),
  };
}

/**
 * WA-M16 «Máte účet?» box for guests (desktop: same box, Bragi's proposal); signed in: one line
 * «Přihlášeni jako …». Nothing while the session check runs (no flash of the box).
 */
function AccountBox({ returnTo }: { returnTo: string }) {
  const me = useMe();
  if (me.isPending) return null;
  if (me.data) return <p className={styles.small}>{`Přihlášeni jako ${me.data.email}. Rezervaci uvidíte v profilu.`}</p>;
  return (
    <div className={styles.accountBox}>
      <Alert type="info" title="Máte účet?">
        Přihlaste se a jméno s e-mailem vyplníme za vás. Rezervovat můžete i bez účtu.
      </Alert>
      <Link to={loginPath(returnTo)} className={styles.accountLink}>
        Přihlásit se
      </Link>
    </div>
  );
}

/** Note of an order being edited (PATCH sends it with the rest). */
function EditNote({ disabled }: { disabled: boolean }) {
  const { editing } = useCart();
  return (
    <div className={styles.fields}>
      <Input label="Poznámka (nepovinné)" placeholder="Např. chléb nakrájet" maxLength={500} disabled={disabled} value={editing?.note ?? ''} onChange={(e) => cart.setEditNote(e.target.value)} />
    </div>
  );
}

/** Mobile step 2 while editing an order: the day, window and note, then «Uložit změny» (contact stays as ordered). */
function EditPickupStep() {
  const state = useCart();
  const shop = useShop();
  const { sub, problemRef, onSubmit } = useSubmitFlow();
  const label = submitLabel(sub.problem, true);
  return (
    <form className={styles.narrow} onSubmit={onSubmit} noValidate aria-busy={sub.sending || undefined}>
      <StepHeader step={2} backTo="/kosik" />
      <div className={styles.block}>
        <EditBanner />
      </div>
      {sub.problem ? (
        <div ref={problemRef} tabIndex={-1} className={`${styles.block} ${styles.focusTarget}`}>
          <ProblemAlert problem={sub.problem} shop={shop} />
        </div>
      ) : null}
      <section className={styles.section} aria-labelledby="zpusob-h">
        <h2 id="zpusob-h" className={styles.h3}>
          Jak si pečivo převezmete?
        </h2>
        <PickupCard shop={shop} />
      </section>
      <WhenSection desktop={false} />
      <section className={styles.section} aria-labelledby="pozn-h">
        <h2 id="pozn-h" className="visually-hidden">
          Poznámka
        </h2>
        <EditNote disabled={sub.sending} />
      </section>
      <div className={styles.actions}>
        <Button type="submit" fullWidth loading={sub.sending} disabled={state.windowId === null} icon={label.icon}>
          {sub.sending ? 'Ukládáme…' : label.label}
        </Button>
      </div>
    </form>
  );
}

export function PickupRoute() {
  return <CheckoutPage step="pickup" />;
}

export function ContactRoute() {
  return <CheckoutPage step="contact" />;
}
