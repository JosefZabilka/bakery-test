import { useEffect, useMemo, useState } from 'react';
import { useMe } from '../account/api';
import { useDays, useSettings } from '../api/queries';
import type { DeliveryRules, Shop } from '../api/types';
import { cart, cartPieces, cartTotal, useCart } from '../cart/cart';
import { useChangeDay } from '../cart/useChangeDay';
import { CartChanges } from '../components/CartChanges';
import { useDeliveryAreas, useDeliveryDays, useDeliverySlots } from '../delivery/api';
import { useDelivery } from '../delivery/DeliveryMeter';
import { draftFromAddress, feeFor, optionSubtitle, validateDelivery, type AreaErrors, type DeliveryState } from '../delivery/model';
import { dayAcc } from '../lib/czechDays';
import { formatCzk, formatMoment, formatPieces, formatWindow } from '../lib/format';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { deliveryDraft, EMPTY_DELIVERY, type DeliveryDraft } from './session';
import styles from '../pages/CheckoutPage.module.css';
import { AreaSelect } from './AreaSelect';
import areaStyles from './AreaSelect.module.css';
import { deliveryCalendar } from './when/calendar';
import { DateField } from './when/DateField';
import { FieldSkeleton, TimeSelect } from './when/TimeSelect';
import { DELIVERY_TIME_ID, timeProblem, useTimeProblem } from './when/timeProblem';
import { DaysError, NoDayAlert, timeErrorText, useCartDayStaysBookable, useTimeProblemLifecycle, WindowsError } from './when/WhenParts';
import when from './when/When.module.css';

// Phase 6 step 2 «Doručit na adresu» (t1069 04): the choice cards, «Kam vezeme» with the area list (T-1176),
// the 1-hour slots (Volno / Plno from the capacities set in the admin) and the total with the fee.

export const METER_ID = 'delivery-meter';

/** Is delivery the chosen and possible way for this cart? (Edits of pickup orders stay pickup.) */
export function useFulfilment() {
  const state = useCart();
  const settings = useSettings();
  const subtotal = cartTotal(state);
  const d = useDelivery(subtotal);
  const canDeliver = d.state === 'reached' && !state.editing;
  return { ...d, subtotal, canDeliver, delivery: canDeliver && state.fulfilment === 'delivery', loading: settings.isPending };
}

type ChoiceProps = { value: 'pickup' | 'delivery'; title: string; subtitle: string; checked: boolean; disabled?: boolean; meter?: boolean; onSelect: () => void };

/** Radio card 358 (04 §1): Selected / Unselected / Disabled. A disabled card is aria-disabled and points to the meter. */
function Choice({ value, title, subtitle, checked, disabled = false, meter = true, onSelect }: ChoiceProps) {
  const descId = `fulfilment-${value}-desc`;
  return (
    <label className={`${styles.choice} ${checked ? styles.choiceChecked : ''} ${disabled ? styles.choiceDisabled : ''}`}>
      <input
        type="radio"
        className="visually-hidden"
        name="fulfilment"
        value={value}
        checked={checked}
        aria-disabled={disabled || undefined}
        aria-describedby={disabled && meter ? `${descId} ${METER_ID}` : descId}
        onChange={onSelect}
        onClick={(e) => {
          if (disabled) {
            e.preventDefault();
            if (meter) document.getElementById(METER_ID)?.focus();
          }
        }}
      />
      <span className={styles.choiceRadio} aria-hidden="true" />
      <span className={styles.strong}>{title}</span>
      <span id={descId} className={styles.small}>
        {subtitle}
      </span>
    </label>
  );
}

/**
 * «Jak si pečivo převezmete?»: pickup vs delivery. Delivery switched off (or an order being edited):
 * the single read-only pickup card of phase 1.
 */
export function FulfilmentChoice({ shop, desktop, fallback }: { shop: Shop | null; desktop: boolean; fallback: React.ReactNode }) {
  const state = useCart();
  const f = useFulfilment();
  const visible = f.rules !== null && f.state !== 'hidden' && !state.editing;
  // Below the minimum again (items removed) or delivery paused meanwhile: back to pickup.
  useEffect(() => {
    if (!f.loading && state.fulfilment === 'delivery' && !f.canDeliver) cart.setFulfilment('pickup');
  }, [f.loading, f.canDeliver, state.fulfilment]);
  if (!visible || !f.rules) return <>{fallback}</>;
  const pickupSub = shop ? `${shop.address} · zdarma` : 'zdarma';
  return (
    <div className={desktop ? styles.choicePair : styles.choiceList} role="radiogroup" aria-labelledby={desktop ? 'zpusob-d' : 'zpusob-h'}>
      <Choice value="pickup" title="Vyzvednu v pekárně" subtitle={pickupSub} checked={!f.delivery} onSelect={() => cart.setFulfilment('pickup')} />
      <Choice
        value="delivery"
        title="Doručit na adresu"
        subtitle={optionSubtitle(f.state as Exclude<DeliveryState, 'hidden'>, f.rules)}
        checked={f.delivery}
        disabled={!f.canDeliver}
        meter={f.state !== 'noArea'}
        onSelect={() => f.canDeliver && cart.setFulfilment('delivery')}
      />
    </div>
  );
}

/** «Kam vezeme» state (T-1176): area id from «Kam vozíme» + street, house number, driver note (per tab; profile prefill). */
export function useDeliveryForm() {
  const me = useMe().data ?? null;
  const rules = useSettings().data?.delivery ?? null;
  const areas = useDeliveryAreas(Boolean(rules?.enabled) && rules?.areaCount !== 0);
  const list = areas.data;
  const [draft, setDraft] = useState<DeliveryDraft>(() => deliveryDraft.get() ?? EMPTY_DELIVERY);
  const [errors, setErrors] = useState<AreaErrors>({});
  const [slotError, setSlotError] = useState<string | undefined>();
  // Signed in with a saved address and nothing picked yet: use it (still editable, this order only).
  const [prefilledFor, setPrefilledFor] = useState<number | null>(null);
  if (me && list && prefilledFor !== me.id) {
    setPrefilledFor(me.id);
    if (draft.areaId === null && !draft.street.trim() && me.address) setDraft(draftFromAddress(me.address, list));
  }
  // The picked area was removed from the list meanwhile: pick again.
  const areaId = list && draft.areaId !== null && !list.some((a) => a.id === draft.areaId) ? null : draft.areaId;
  useEffect(() => deliveryDraft.set({ ...draft, areaId }), [draft, areaId]);
  const current = { ...draft, areaId };
  const area = list?.find((a) => a.id === areaId) ?? null;

  const field = (name: 'street' | 'houseNumber' | 'note') => ({
    name: `delivery-${name}`,
    value: draft[name],
    error: errors[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = { ...draft, [name]: e.target.value };
      setDraft(next);
      if (errors[name]) setErrors((x) => ({ ...x, [name]: validateDelivery(next, list)[name] }));
    },
    onBlur: () => setErrors((x) => ({ ...x, [name]: validateDelivery(current, list)[name] })),
  });

  // Changing the area keeps the typed street and number.
  const pickArea = (id: number) => {
    setDraft((d) => ({ ...d, areaId: id }));
    setErrors((x) => ({ ...x, areaId: undefined }));
  };

  /** Before «Pokračovat» / «Odeslat»: area, street, number and a slot. Focuses the first problem. */
  const validate = async (): Promise<boolean> => {
    const found = validateDelivery(current, list);
    // Without an area the address fields are hidden: only the area error shows (W-M63).
    const shown: AreaErrors = found.areaId ? { areaId: found.areaId } : found;
    setErrors(shown);
    const slotMissing = !cart.get().slotId;
    setSlotError(slotMissing ? 'Vyberte čas doručení.' : undefined);
    const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
    const first = (['areaId', 'street', 'houseNumber', 'note'] as const).find((k) => shown[k]);
    if (first) {
      focus({ areaId: 'd-area', street: 'd-street', houseNumber: 'd-number', note: 'd-note' }[first]);
      return false;
    }
    if (slotMissing) {
      focus('d-slots');
      return false;
    }
    return true;
  };

  return { draft: current, area, areas, field, errors, pickArea, slotError, clearSlotError: () => setSlotError(undefined), validate };
}

export type DeliveryForm = ReturnType<typeof useDeliveryForm>;

const AREA_HELP = 'Vozíme jen do obcí ze seznamu. Vaše chybí? Vyzvedněte si objednávku v pekárně zdarma.';

/** «Kam vezeme» (T-1176 W-M60–W-M67 / W-D25–W-D30): «Oblast doručení», then street, number and the driver note. */
export function AddressSection({ form, desktop }: { form: DeliveryForm; desktop: boolean }) {
  const H = desktop ? 'h2' : 'h3';
  const { areas } = form;
  return (
    <section className={styles.section} aria-labelledby="adresa-h">
      <H id="adresa-h" className={desktop ? styles.h3l : styles.h3}>
        {desktop ? '2\u00a0\u00a0Kam vezeme' : 'Kam vezeme'}
      </H>
      <div className={styles.address}>
        {areas.isPending ? (
          <div className={areaStyles.skeleton} aria-busy="true">
            <span className={areaStyles.label}>Oblast doručení</span>
            <span className={areaStyles.skeletonField} />
            <span className={areaStyles.skeletonLine} />
            <span className="visually-hidden">Načítáme seznam obcí</span>
          </div>
        ) : areas.isError || !areas.data ? (
          <Alert type="error" title="Seznam obcí se nepodařilo načíst">
            <p className={areaStyles.alertText}>Zkuste to znovu. Když to nepůjde, vyzvedněte si objednávku v pekárně zdarma.</p>
            <Button variant="secondary" size="M" icon="refresh" loading={areas.isFetching} onClick={() => void areas.refetch()}>
              Zkusit znovu
            </Button>
          </Alert>
        ) : (
          <AreaSelect id="d-area" areas={areas.data} value={form.draft.areaId} onChange={form.pickArea} error={form.errors.areaId} helper={form.area ? undefined : AREA_HELP} />
        )}
        {form.area ? (
          <div className={areaStyles.reveal}>
            <div className={areaStyles.streetRow}>
              <Input id="d-street" label="Ulice" autoComplete="address-line1" maxLength={120} {...form.field('street')} />
              <Input id="d-number" label="Číslo domu" autoComplete="off" maxLength={20} {...form.field('houseNumber')} />
            </div>
            <Input id="d-note" className={areaStyles.halfNote} label="Poznámka pro řidiče (nepovinné)" placeholder="Např. 2. patro, zvonek Novák" maxLength={200} {...form.field('note')} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function slotsProblem(reason: string | null, date: string, orderDeadline: string): string {
  switch (reason) {
    case 'deadline_passed':
      return `Na ${dayAcc(date, false)} už doručení nestihneme objednat (do ${formatMoment(orderDeadline)}). Vyberte jiný den, nebo si objednávku vyzvedněte.`;
    case 'closed':
    case 'no_slots':
      return `Na ${dayAcc(date, false)} nevozíme. Vyberte jiný den, nebo si objednávku vyzvedněte.`;
    case 'out_of_range':
      return 'Tak daleko dopředu doručení objednat nejde. Vyberte bližší den.';
    default:
      return 'Doručení na tento den teď nejde. Vyberte jiný den, nebo si objednávku vyzvedněte.';
  }
}

/**
 * «Kdy to má být u vás» (T-1225 for delivery): «Den doručení» calendar from the admin's delivery days
 * (/public/delivery-days) + «Čas doručení» list of the day's slots (Volno / Plno from the capacities).
 */
export function DeliveryWhen({ form, desktop, rules }: { form: DeliveryForm; desktop: boolean; rules: DeliveryRules }) {
  const state = useCart();
  const date = state.date;
  const days = useDays();
  const settings = useSettings();
  const deliveryDays = useDeliveryDays();
  const { changeDay, changes, error } = useChangeDay();
  const cal = useMemo(() => deliveryCalendar(days.data?.days ?? [], deliveryDays.data ?? [], settings.data?.now), [days.data, deliveryDays.data, settings.data?.now]);
  const noDay = useCartDayStaysBookable(days.data?.days, date, changeDay);
  const slots = useDeliverySlots(date);
  const problem = useTimeProblem();
  useTimeProblemLifecycle(date);
  // A slot that is full now (or gone) can't stay selected; a full one says so on the field (K-M07).
  useEffect(() => {
    if (!slots.data || !state.slotId) return;
    const s = slots.data.slots.find((x) => x.id === state.slotId);
    if (!s || s.state === 'full' || !slots.data.available) {
      cart.setSlot(null);
      if (s && s.state === 'full') timeProblem.set({ kind: 'filled', id: s.id, label: formatWindow(s.start, s.end) });
    }
  }, [slots.data, state.slotId]);
  const data = slots.data;
  const unavailable = data && !data.available && data.reason !== 'full';
  const options = (data?.slots ?? []).map((s) => ({ id: s.id, start: s.start, label: formatWindow(s.start, s.end), full: s.state === 'full' }));
  const H = desktop ? 'h2' : 'h3';
  const daysPending = days.isPending || deliveryDays.isPending;
  const daysFailed = (days.isError && !days.data) || (deliveryDays.isError && !deliveryDays.data);
  return (
    <section className={styles.section} aria-labelledby="slot-h" aria-busy={daysPending || slots.isFetching ? true : undefined}>
      <H id="slot-h" className={desktop ? styles.h3l : styles.h3}>
        {desktop ? '3\u00a0\u00a0Kdy to má být u vás' : 'Kdy'}
      </H>
      {daysFailed ? (
        <DaysError
          title="Dny doručení se nepodařilo načíst"
          loading={days.isFetching || deliveryDays.isFetching}
          onRetry={() => {
            void days.refetch();
            void deliveryDays.refetch();
          }}
        />
      ) : (
        <div className={when.row}>
          {daysPending ? (
            <FieldSkeleton label="Den doručení" />
          ) : (
            <DateField id="d-day" label="Den doručení" cal={cal} value={date} onChange={(d) => void changeDay(d)} settings={settings.data} disabledText={noDay ? 'Teď nejde nic objednat' : undefined} />
          )}
          {noDay || unavailable || (slots.isError && !data) ? null : daysPending || !data ? (
            <FieldSkeleton label="Čas doručení" />
          ) : (
            <TimeSelect
              id={DELIVERY_TIME_ID}
              label="Čas doručení"
              options={options}
              value={state.slotId ?? null}
              onChange={(id) => {
                cart.setSlot(id);
                form.clearSlotError();
                timeProblem.set(null);
              }}
              error={form.slotError ?? timeErrorText(problem, options, 'Vyberte čas doručení.')}
              helper={`Přivezeme nejpozději do ${rules.windowMinutes}\u00a0minut od začátku zvoleného času.`}
              disabledText={data.reason === 'full' && date ? `Na ${dayAcc(date, false)} už není volný čas` : undefined}
            />
          )}
        </div>
      )}
      {noDay ? <NoDayAlert /> : null}
      {changes ? <CartChanges date={changes.date} lines={changes.lines} /> : null}
      {error ? <Alert type="error" title={error} /> : null}
      {slots.isError && !data ? <WindowsError title="Časy doručení se nepodařilo načíst" what="Den doručení" loading={slots.isFetching} onRetry={() => void slots.refetch()} /> : null}
      {unavailable && date ? <Alert type="warning" title={slotsProblem(data.reason, date, data.orderDeadline)} /> : null}
      {data?.reason === 'full' && date ? <Alert type="warning" title={`Na ${dayAcc(date, false)} už máme rozvoz plný. Vyberte jiný den.`} /> : null}
    </section>
  );
}

/** «Doprava» + «Celkem» with the fee (W-M10 §3.5). */
export function DeliveryTotal({ rules }: { rules: DeliveryRules }) {
  const state = useCart();
  const subtotal = cartTotal(state);
  const fee = feeFor(rules, subtotal);
  return (
    <div className={styles.totalBlock}>
      <div className={styles.totalRow}>
        <span className={styles.muted}>Doprava</span>
        <span>{fee === 0 ? 'zdarma' : formatCzk(fee)}</span>
      </div>
      <div className={styles.totalRow}>
        <span className={styles.strong}>Celkem · {formatPieces(cartPieces(state))}</span>
        <span className={styles.price}>{formatCzk(subtotal + fee)}</span>
      </div>
      <p className={styles.small}>Platíte až při převzetí, hotově nebo kartou.</p>
    </div>
  );
}

/** The chosen slot's times for summaries («8:00–9:00»), or null while loading / none chosen. */
export function useChosenSlot(): { start: string; end: string } | null {
  const state = useCart();
  const slots = useDeliverySlots(state.date, state.fulfilment === 'delivery');
  return slots.data?.slots.find((s) => s.id === state.slotId) ?? null;
}
