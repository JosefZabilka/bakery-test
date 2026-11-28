import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useMe } from '../account/api';
import { ApiError } from '../api/client';
import { useSettings } from '../api/queries';
import type { AddressCheck, DeliveryAddress, DeliveryRules, Shop } from '../api/types';
import { cart, cartPieces, cartTotal, useCart } from '../cart/cart';
import { addressKey, checkAddress, useAddressCheck, useDeliverySlots } from '../delivery/api';
import { useDelivery } from '../delivery/DeliveryMeter';
import { addressComplete, checkHint, feeFor, formatPostcode, optionSubtitle, replyLabel, validateAddress, type AddressErrors, type CheckHint, type DeliveryState } from '../delivery/model';
import { dayAcc } from '../lib/czechDays';
import { formatCzk, formatDay, formatMoment, formatPieces, formatWindow } from '../lib/format';
import { Alert } from '../ui/Alert';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { TimeSlot } from '../ui/TimeSlot';
import { deliveryDraft, EMPTY_DELIVERY, type DeliveryDraft } from './session';
import styles from '../pages/CheckoutPage.module.css';

// Phase 6 step 2 «Doručit na adresu» (t1069 04): the choice cards, «Kam vezeme» with the area check,
// the 1-hour slots, the «Doručení je žádost» note and the total with the fee.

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

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type ChoiceProps = { value: 'pickup' | 'delivery'; title: string; subtitle: string; checked: boolean; disabled?: boolean; onSelect: () => void };

/** Radio card 358 (04 §1): Selected / Unselected / Disabled. A disabled card is aria-disabled and points to the meter. */
function Choice({ value, title, subtitle, checked, disabled = false, onSelect }: ChoiceProps) {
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
        aria-describedby={disabled ? `${descId} ${METER_ID}` : descId}
        onChange={onSelect}
        onClick={(e) => {
          if (disabled) {
            e.preventDefault();
            document.getElementById(METER_ID)?.focus();
          }
        }}
      />
      <span className={styles.choiceRadio} aria-hidden="true" />
      <span className={styles.optionText}>
        <span className={styles.strong}>{title}</span>
        <span id={descId} className={styles.small}>
          {subtitle}
        </span>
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
        onSelect={() => f.canDeliver && cart.setFulfilment('delivery')}
      />
    </div>
  );
}

type Hint = CheckHint | { tone: 'checking'; text: string; offerPickup: false } | null;

/** «Kam vezeme» state: draft per tab (prefilled from the profile address), blur checks, area check. */
export function useDeliveryForm() {
  const queryClient = useQueryClient();
  const me = useMe().data ?? null;
  const rules = useSettings().data?.delivery ?? null;
  const [draft, setDraft] = useState<DeliveryDraft>(() => deliveryDraft.get() ?? EMPTY_DELIVERY);
  const [errors, setErrors] = useState<AddressErrors>({});
  const [slotError, setSlotError] = useState<string | undefined>();
  const [committed, setCommitted] = useState<DeliveryAddress | null>(() => (addressComplete(draft) ? draft : null));
  // Signed in with a saved address and nothing typed yet: use it (still editable, this order only).
  const [prefilledFor, setPrefilledFor] = useState<number | null>(null);
  if (me && prefilledFor !== me.id) {
    setPrefilledFor(me.id);
    if (!draft.street.trim() && !draft.city.trim() && me.address) {
      const next = { street: me.address.street, city: me.address.city, postcode: formatPostcode(me.address.postcode), note: me.address.note ?? '' };
      setDraft(next);
      if (addressComplete(next)) setCommitted(next);
    }
  }
  useEffect(() => deliveryDraft.set(draft), [draft]);

  const same = committed !== null && addressKey(committed).join('|') === addressKey(draft).join('|');
  const check = useAddressCheck(same ? committed : null);
  const checkError = check.error instanceof ApiError ? check.error : null;
  // A 422 from the check names the field; anything else (429, 5xx, network) lets the request through.
  const checkFailed = Boolean(check.error) && checkError?.status !== 422;
  const fieldErrors: AddressErrors = { ...errors };
  if (same && checkError?.status === 422) {
    Object.entries(checkError.fields).forEach(([k, v]) => {
      if (k === 'street' || k === 'city' || k === 'postcode') fieldErrors[k] = fieldErrors[k] ?? v;
    });
  }

  let hint: Hint = null;
  if (same && rules) {
    if (check.isFetching && !check.data) hint = { tone: 'checking', text: 'Ověřujeme adresu…', offerPickup: false };
    else if (check.data) hint = checkHint(check.data, draft.street, rules.areaKm);
    else if (checkFailed) hint = checkHint('failed', draft.street, rules.areaKm);
  }

  const commitIfComplete = (next: DeliveryDraft) => {
    if (addressComplete(next)) setCommitted({ street: next.street, city: next.city, postcode: next.postcode });
  };

  const field = (name: keyof DeliveryDraft) => ({
    name: `delivery-${name}`,
    value: draft[name],
    error: fieldErrors[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = { ...draft, [name]: e.target.value };
      setDraft(next);
      if (errors[name]) setErrors((x) => ({ ...x, [name]: validateAddress(next)[name] }));
    },
    onBlur: () => {
      if (draft[name].trim() !== '' || errors[name]) setErrors((x) => ({ ...x, [name]: validateAddress(draft)[name] }));
      if (name !== 'note') commitIfComplete(draft);
    },
  });

  /** Before «Pokračovat» / «Odeslat»: formats, the area check (waits for it) and a slot. Focuses the first problem. */
  const validate = async (): Promise<boolean> => {
    const found = validateAddress(draft);
    setErrors(found);
    const slotMissing = !cart.get().slotId;
    setSlotError(slotMissing ? 'Vyberte čas doručení.' : undefined);
    const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
    const first = (['street', 'postcode', 'city', 'note'] as const).find((k) => found[k]);
    if (first) {
      focus(`d-${first}`);
      return false;
    }
    const address = { street: draft.street, city: draft.city, postcode: draft.postcode };
    setCommitted(address);
    let result: AddressCheck | 'failed';
    try {
      result = await queryClient.fetchQuery({ queryKey: addressKey(address), queryFn: () => checkAddress(address), staleTime: 10 * 60_000 });
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        focus('d-street');
        return false;
      }
      result = 'failed';
    }
    if (result !== 'failed' && !result.inArea) {
      focus('d-street');
      return false;
    }
    if (slotMissing) {
      focus('d-slots');
      return false;
    }
    return true;
  };

  return { draft, field, hint, slotError, clearSlotError: () => setSlotError(undefined), validate };
}

export type DeliveryForm = ReturnType<typeof useDeliveryForm>;

function AddressHint({ hint }: { hint: Hint }) {
  const tone = hint?.tone;
  return (
    <div className={styles.hintBox} role="status" aria-live="polite">
      {hint ? (
        <p className={`${styles.hint} ${tone === 'ok' ? styles.hintOk : tone === 'error' ? styles.hintError : ''}`}>
          <Icon name={tone === 'ok' ? 'check' : tone === 'error' ? 'error' : tone === 'warning' ? 'warning' : 'progress_activity'} size={16} spin={tone === 'checking'} className={styles.hintIcon} />
          <span>{hint.text}</span>
        </p>
      ) : null}
      {hint?.offerPickup ? (
        <button type="button" className={styles.linkButton} onClick={() => cart.setFulfilment('pickup')}>
          Vyzvednu v pekárně
        </button>
      ) : null}
    </div>
  );
}

/** «Kam vezeme» (W-M10 §3.2): street, PSČ + town (the API needs the postcode for the area list), driver note. */
export function AddressSection({ form, desktop }: { form: DeliveryForm; desktop: boolean }) {
  const H = desktop ? 'h2' : 'h3';
  return (
    <section className={styles.section} aria-labelledby="adresa-h">
      <H id="adresa-h" className={desktop ? styles.h3l : styles.h3}>
        {desktop ? '2\u00a0\u00a0Kam vezeme' : 'Kam vezeme'}
      </H>
      <div className={styles.address}>
        <Input id="d-street" label="Ulice a číslo" autoComplete="address-line1" maxLength={160} {...form.field('street')} />
        <div className={styles.addressRow}>
          <Input id="d-postcode" label="PSČ" inputMode="numeric" autoComplete="postal-code" maxLength={6} placeholder="616 00" {...form.field('postcode')} />
          <Input id="d-city" label="Město" autoComplete="address-level2" maxLength={80} placeholder="Brno" {...form.field('city')} />
        </div>
        <AddressHint hint={form.hint} />
        <Input id="d-note" label="Poznámka pro řidiče (nepovinné)" placeholder="Např. 2. patro, zvonek Novák" maxLength={200} {...form.field('note')} />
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

/** 1-hour slots of the cart's day (Time slot Free / Selected / Full), with loading, error and full states. */
export function DeliverySlots({ form, desktop, rules }: { form: DeliveryForm; desktop: boolean; rules: DeliveryRules }) {
  const state = useCart();
  const date = state.date;
  const slots = useDeliverySlots(date);
  // A slot that is full now (or gone) can't stay selected.
  useEffect(() => {
    if (!slots.data || !state.slotId) return;
    const s = slots.data.slots.find((x) => x.id === state.slotId);
    if (!s || s.state === 'full' || !slots.data.available) cart.setSlot(null);
  }, [slots.data, state.slotId]);
  const data = slots.data;
  const unavailable = data && !data.available && data.reason !== 'full';
  return (
    <section className={styles.section} aria-labelledby="slot-h">
      <h3 id="slot-h" className={desktop ? 'visually-hidden' : styles.h3}>
        {date ? `${capital(formatDay(date))}, kdy to má být u vás` : 'Kdy to má být u vás'}
      </h3>
      {slots.isError && !data ? (
        <Alert type="error" title="Časy doručení se nepodařilo načíst.">
          <button type="button" className={styles.inlineLink} onClick={() => void slots.refetch()}>
            Zkusit znovu
          </button>
        </Alert>
      ) : null}
      {unavailable && date ? <Alert type="warning" title={slotsProblem(data.reason, date, data.orderDeadline)} /> : null}
      {data?.reason === 'full' && date ? <Alert type="warning" title={`Na ${dayAcc(date, false)} už máme rozvoz plný. Vyberte jiný den.`} /> : null}
      {slots.isPending && date ? (
        <div className={`${styles.slots} ${styles.slots4}`} aria-busy="true" aria-label="Načítáme časy doručení">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={styles.slotSkeleton} />
          ))}
        </div>
      ) : data && !unavailable ? (
        <div id="d-slots" tabIndex={-1} className={`${styles.slots} ${styles.slots4} ${styles.focusTarget}`} role="radiogroup" aria-labelledby="slot-h" aria-describedby={form.slotError ? 'd-slots-error' : undefined}>
          {data.slots.map((s) => (
            <TimeSlot
              key={s.id}
              name="slot"
              value={String(s.id)}
              label={formatWindow(s.start, s.end)}
              state={s.state === 'full' ? 'full' : state.slotId === s.id ? 'selected' : 'free'}
              onSelect={() => {
                cart.setSlot(s.id);
                form.clearSlotError();
              }}
            />
          ))}
        </div>
      ) : null}
      {form.slotError ? (
        <p id="d-slots-error" className={styles.fieldError} role="alert">
          {form.slotError}
        </p>
      ) : null}
      {data && !unavailable ? <p className={styles.small}>{`Přivezeme nejpozději do ${rules.windowMinutes}\u00a0minut od začátku zvoleného času.`}</p> : null}
    </section>
  );
}

/** Alert Type=Info «Doručení je žádost» (W-M10 §3.4). */
export function DeliveryRequestNote({ rules }: { rules: DeliveryRules }) {
  return (
    <Alert type="info" title="Doručení je žádost">
      {`Potvrdíme ho e-mailem ${replyLabel(rules.replyWithinHours)} v otevírací době. Když ho nepotvrdíme, připravíme objednávku k vyzvednutí.`}
    </Alert>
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
