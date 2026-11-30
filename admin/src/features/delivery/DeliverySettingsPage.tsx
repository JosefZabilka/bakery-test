import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useBeforeUnload, useBlocker } from 'react-router';
import { ApiError } from '../../api/client';
import type { DeadlineRule, DeliverySettings } from '../../api/types';
import { czk, longDate, plural, pragueToday, WEEKDAY_SHORT_TITLES, WEEKDAY_TITLES } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Checkbox } from '../../ui/Checkbox';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import { useDeliverySettings, usePendingRequests, usePublicDelivery, useSaveDeliverySettings } from './api';
import {
  areaLabel,
  blankZone,
  cartText,
  datesLabel,
  DEADLINE_TIMES,
  deadlineLabel,
  deadlinePreview,
  DEFAULT_PAUSED_MESSAGE,
  dayLong,
  dayMonth,
  feeLabel,
  mapServerErrors,
  MESSAGE_MAX,
  REPLY_OPTIONS,
  replyLabel,
  resumesOn,
  rowKey,
  sameBody,
  SLOT_TIMES,
  timeRange,
  toBody,
  toForm,
  validate,
  waitingLabel,
  webState,
  zonesErrorFooter,
  zonesFooter,
  type DeliveryForm,
  type SlotForm,
  type ZoneForm,
} from './model';
import styles from './DeliverySettingsPage.module.css';

const TITLE = 'Doručení';
const LEAD = 'Podmínky bloku „Velké objednávky dovezeme“ na webu. Platí pro žádosti o doručení z košíku.';
/** «Otevřít žádosti»: Rezervace, whole week, chips Doručení + Nová (T-1069 02 §3). */
export const REQUESTS_LINK = '/rezervace?den=tyden&zpusob=doruceni&stav=new';
const clock = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });

/** «Uloženo dnes v 9:12» / «Uloženo 27. 11. v 9:12». */
export function savedLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const day = pragueToday(new Date(iso));
  return `Uloženo ${day === pragueToday(now) ? 'dnes' : dayMonth(day)} v ${clock.format(new Date(iso))}`;
}

/** D11–D18: delivery rules, pause, slots and the area list, with a live preview of the website. */
export function DeliverySettingsPage() {
  const settings = useDeliverySettings();
  useEffect(() => {
    document.title = 'Doručení · Pekárna U Lípy';
  }, []);
  if (settings.isPending) return <LoadingState />;
  if (settings.isError) {
    return (
      <div className={styles.page}>
        <PageHeader title={TITLE} lead={LEAD} />
        <div className={styles.errorRow}>
          <Alert title="Nastavení doručení se nepodařilo načíst">Seznam obcí ani poplatky teď neukážeme. Web zákazníkům doručení nabízí dál podle posledního uložení.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void settings.refetch()} loading={settings.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      </div>
    );
  }
  // A new answer (load, save, undo) restarts the form from it; keyed by the answer itself, not its timestamp.
  return <SettingsForm key={versionOf(settings.data)} saved={settings.data} />;
}

const versions = new WeakMap<object, number>();
let lastVersion = 0;
function versionOf(data: object): number {
  const known = versions.get(data);
  if (known) return known;
  versions.set(data, ++lastVersion);
  return lastVersion;
}

function LoadingState() {
  const field = (
    <span className={styles.skeletonField}>
      <Skeleton width={96} height={12} />
      <Skeleton height={36} />
    </span>
  );
  return (
    <div className={styles.page} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme nastavení doručení…</span>
      <PageHeader title={TITLE} lead={LEAD} actions={<Button icon="check" disabled>Uložit změny</Button>} />
      <div className={styles.columns} aria-hidden="true">
        <div className={styles.column}>
          <Card>
            <span className={styles.statusRow}>
              <Skeleton width={40} height={24} />
              <span className={styles.statusText}>
                <Skeleton width={205} height={12} />
                <Skeleton width={220} height={12} />
              </span>
              <Skeleton width={86} height={20} />
            </span>
          </Card>
          {[0, 1].map((i) => (
            <Card key={i} title={<Skeleton width={180} height={14} />}>
              <div className={styles.row2}>
                {field}
                {field}
              </div>
              <div className={styles.row2}>
                {field}
                {field}
              </div>
            </Card>
          ))}
          <Card flush title={<Skeleton width={120} height={14} />}>
            {[0, 1, 2].map((i) => (
              <span key={i} className={styles.zoneSkeleton}>
                <Skeleton width={88} height={36} />
                <Skeleton height={36} />
              </span>
            ))}
          </Card>
        </div>
        <div className={styles.column}>
          <Card title={<Skeleton width={160} height={14} />}>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={styles.previewRow}>
                <Skeleton width={90} height={12} />
                <Skeleton width={110} height={12} />
              </span>
            ))}
          </Card>
          <Card title={<Skeleton width={100} height={14} />}>
            {[0, 1, 2].map((i) => (
              <span key={i} className={styles.previewRow}>
                <Skeleton width={150} height={12} />
                <Skeleton width={30} height={12} />
              </span>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}

const deadlineOptions = (days: number[], current: DeadlineRule) => {
  const rules = days.flatMap((d) => DEADLINE_TIMES.map((time) => ({ daysBefore: d, time })));
  if (!rules.some((r) => r.daysBefore === current.daysBefore && r.time === current.time)) rules.push(current);
  return rules.sort((a, b) => b.daysBefore - a.daysBefore || a.time.localeCompare(b.time)).map((r) => ({ value: `${r.daysBefore}|${r.time}`, label: deadlineLabel(r) }));
};
const parseRule = (v: string): DeadlineRule => ({ daysBefore: Number(v.split('|')[0]), time: v.split('|')[1] ?? '18:00' });
const digits = (v: string) => v.replace(/[^\d]/g, '').slice(0, 6);
const fieldCount = (n: number) => `${n} ${plural(n, 'pole', 'pole', 'polí')}`;

function SettingsForm({ saved }: { saved: DeliverySettings }) {
  const initial = useMemo(() => toForm(saved), [saved]);
  const [form, setForm] = useState<DeliveryForm>(initial);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saveFailed, setSaveFailed] = useState<string | null>(null);
  const save = useSaveDeliverySettings();
  const toast = useToast();
  const shop = usePublicDelivery().data;
  const today = pragueToday();
  const dirty = !sameBody(form, initial);
  const pending = usePendingRequests(form.paused && saved.pendingRequests > 0);

  const allErrors = { ...validate(form, today), ...serverErrors };
  const errors = Object.fromEntries(Object.entries(allErrors).filter(([k]) => submitted || touched.has(k) || k in serverErrors));
  const errorCount = Object.keys(errors).length;

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !save.isPending && currentLocation.pathname !== nextLocation.pathname);
  useBeforeUnload((e) => {
    if (dirty) e.preventDefault();
  });

  const set = (patch: Partial<DeliveryForm>, field?: string) => {
    setForm((f) => ({ ...f, ...patch }));
    if (field && field in serverErrors) setServerErrors((errs) => Object.fromEntries(Object.entries(errs).filter(([k]) => k !== field)));
  };
  const blur = (field: string) => () => setTouched((t) => new Set(t).add(field));
  const setSlot = (key: string, patch: Partial<SlotForm>) => {
    setForm((f) => ({ ...f, slots: f.slots.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
    setTouched((t) => new Set(t).add(`slot:${key}`));
  };
  const setZone = (key: string, patch: Partial<ZoneForm>) => {
    setForm((f) => ({ ...f, zones: f.zones.map((z) => (z.key === key ? { ...z, ...patch } : z)) }));
    const changed = Object.keys(patch).map((k) => `zone:${key}:${k}`);
    if (changed.some((k) => k in serverErrors)) setServerErrors((errs) => Object.fromEntries(Object.entries(errs).filter(([k]) => !changed.includes(k) && !k.startsWith(`zone:${key}:city`))));
  };

  const focusFirstError = () =>
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>('form [aria-invalid="true"]');
      el?.focus();
    }, 0);

  const send = () => {
    setSaveFailed(null);
    const { body, slotOrder, zoneOrder } = toBody(form);
    const wasPaused = saved.pausedActive;
    save.mutate(body, {
      onSuccess: (data) => {
        if (!wasPaused && data.pausedActive) {
          toast.show({ message: 'Doručení je dočasně nedostupné. Web ho přestal nabízet.', actionLabel: 'Vrátit', onAction: () => save.mutate({ paused: false }) });
        } else if (wasPaused && !data.pausedActive) {
          const back = { paused: true, pausedUntil: saved.settings.pausedUntil, pausedMessage: saved.settings.pausedMessage };
          toast.show({ message: 'Doručení je zase zapnuté. Web ho nabízí.', actionLabel: 'Vrátit', onAction: () => save.mutate(back) });
        } else toast.show({ message: 'Nastavení doručení uloženo. Web ho ukáže do minuty.' });
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'validation_failed') {
          setServerErrors(mapServerErrors(err.fields, slotOrder, zoneOrder));
          setSubmitted(true);
          focusFirstError();
        } else setSaveFailed(err instanceof ApiError && err.status > 0 && err.status < 500 ? err.message : 'Server neodpověděl. Zadané hodnoty zůstaly, zkuste uložit znovu.');
      },
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || save.isPending) return;
    setSubmitted(true);
    if (Object.keys(validate(form, today)).length > 0) {
      focusFirstError();
      return;
    }
    send();
  };
  const discard = () => {
    setForm(initial);
    setTouched(new Set());
    setSubmitted(false);
    setServerErrors({});
    setSaveFailed(null);
  };

  const status = saveFailed ? (
    <span className={styles.statusFailed}>Neuloženo</span>
  ) : dirty ? (
    <span className={styles.statusDirty}>Neuložené změny</span>
  ) : (
    <span className="t-small t-muted">{savedLabel(saved.savedAt)}</span>
  );
  const saveButton = (
    <Button type="submit" icon="check" loading={save.isPending} aria-disabled={!dirty || undefined} className={dirty ? undefined : styles.saveOff}>
      Uložit změny
    </Button>
  );

  const min = Number(form.minOrderCzk) || 0;
  const fee = Number(form.feeCzk) || 0;
  const free = form.freeFromCzk.trim() === '' ? null : Number(form.freeFromCzk) || null;
  const restart = resumesOn(form, saved);
  const street = shop?.street ?? '';
  const pausedSub = form.paused || !form.enabled;
  const savedNow = !dirty && pausedSub;
  const exampleMissing = min > 340 ? 340 : min;
  const pendingDates = (pending.data?.requests ?? []).map((r) => r.date);
  const pendingCount = pending.data?.counts.pending ?? saved.pendingRequests;
  const badge = !form.enabled ? (
    <Badge tone="neutral">Vypnuto</Badge>
  ) : !form.paused ? (
    <Badge tone="success">Doručujeme</Badge>
  ) : !dirty && saved.settings.pausedUntil ? (
    <Badge tone="warning">{`Nedostupné do ${dayMonth(saved.settings.pausedUntil)}`}</Badge>
  ) : (
    <Badge tone="warning">Nedostupné</Badge>
  );

  return (
    <form className={styles.page} onSubmit={submit} noValidate>
      <PageHeader
        title={TITLE}
        lead={LEAD}
        actions={
          <span className={styles.headerActions}>
            {status}
            <span className={styles.desktopSave}>{saveButton}</span>
          </span>
        }
      />

      {errorCount > 0 && dirty ? (
        <div className={styles.errorAlert} role="alert">
          <Icon name="error" />
          <span className={styles.errorAlertText}>Opravte {fieldCount(errorCount)}, pak půjde nastavení uložit.</span>
          <Button variant="text" onClick={discard}>
            Vrátit uložené hodnoty
          </Button>
        </div>
      ) : null}
      {saveFailed ? (
        <div className={styles.failed} role="alert">
          <Icon name="error" className={styles.failedIcon} />
          <span className={styles.failedText}>
            <span className={styles.failedTitle}>Nastavení se neuložilo</span>
            <span>{saveFailed}</span>
          </span>
          <Button variant="secondary" onClick={send} loading={save.isPending}>
            Uložit znovu
          </Button>
        </div>
      ) : null}

      <div className={styles.columns}>
        <div className={styles.column}>
          <Card className={styles.stateCard}>
            <div className={styles.statusRow}>
              <Toggle
                checked={form.paused}
                hideLabel
                label="Doručení dočasně nedostupné"
                onChange={(paused) => set({ paused, untilRevoked: paused ? form.untilRevoked : false, pausedMessage: paused && !form.pausedMessage.trim() ? DEFAULT_PAUSED_MESSAGE : form.pausedMessage })}
              />
              <span className={styles.statusText}>
                <span className="t-body-strong">Doručení dočasně nedostupné</span>
                <span className="t-secondary">Zapněte, když teď nemůžete rozvážet (nemoc, porucha auta). Web přestane doručení nabízet, osobní vyzvednutí běží dál.</span>
              </span>
              {badge}
            </div>
            {!form.enabled ? (
              <div className={styles.offNote}>
                <span className="t-secondary">Doručení není zapnuté, web ho nenabízí. Podmínky níže se použijí, až ho zapnete.</span>
                <Button variant="secondary" icon="check" onClick={() => set({ enabled: true })}>
                  Zapnout doručení
                </Button>
              </div>
            ) : null}
            {form.paused ? (
              <>
                <div className={styles.row2}>
                  <Input
                    label="Do kdy"
                    type="date"
                    min={today}
                    value={form.untilRevoked ? '' : form.pausedUntil}
                    disabled={form.untilRevoked}
                    error={errors.pausedUntil}
                    helper={
                      form.untilRevoked
                        ? 'Doručení zůstane vypnuté, dokud ho sami nezapnete.'
                        : `${form.pausedUntil ? `Do ${longDate(form.pausedUntil)} včetně. ` : ''}Pak se doručení samo zase zapne. Jde zvolit i „Do odvolání“.`
                    }
                    onChange={(e) => set({ pausedUntil: e.target.value }, 'pausedUntil')}
                    onBlur={blur('pausedUntil')}
                  />
                  <Checkbox className={styles.revoke} label="Do odvolání" checked={form.untilRevoked} onChange={(e) => set({ untilRevoked: e.target.checked }, 'pausedUntil')} />
                </div>
                <div className={styles.textareaField}>
                  <label htmlFor="paused-message" className="t-label">
                    Zpráva pro zákazníky
                  </label>
                  <textarea
                    id="paused-message"
                    className={`${styles.textarea} ${errors.pausedMessage ? styles.invalid : ''}`}
                    rows={2}
                    maxLength={MESSAGE_MAX}
                    value={form.pausedMessage}
                    aria-describedby="paused-message-note"
                    aria-invalid={errors.pausedMessage ? true : undefined}
                    onChange={(e) => set({ pausedMessage: e.target.value }, 'pausedMessage')}
                    onBlur={blur('pausedMessage')}
                  />
                  <span id="paused-message-note" className={errors.pausedMessage ? styles.noteError : 't-small t-muted'}>
                    {errors.pausedMessage ?? `Web ji ukáže místo podmínek doručení. ${form.pausedMessage.length} ze ${MESSAGE_MAX} znaků.`}
                  </span>
                </div>
                {pendingCount > 0 ? (
                  <div className={styles.waiting} role="status">
                    <Icon name="warning" className={styles.waitingIcon} />
                    <span className={styles.waitingText}>
                      <span className={styles.waitingTitle}>{waitingLabel(pendingCount)}</span>
                      <span>
                        {pendingDates.length ? `Na ${datesLabel(pendingDates)} ` : ''}Vyřešte je v Rezervacích – tyto zákazníky web neupozorní.
                      </span>
                    </span>
                    <ButtonLink to={REQUESTS_LINK} variant="secondary">
                      Otevřít žádosti
                    </ButtonLink>
                  </div>
                ) : null}
              </>
            ) : null}
          </Card>

          <Card title={<CardTitle title="Velké objednávky dovezeme" sub={pausedSub ? 'Platí, až doručení znovu zapnete. Web je teď neukazuje.' : 'Hodnoty ukazuje web na úvodní stránce, v košíku a v potvrzení objednávky.'} />}>
            {/* T-1176: no «Kam dovezeme» radius any more, where we deliver is the «Kam vozíme» list. */}
            <div className={styles.row2}>
              <Input
                label="Doručení od"
                unit="Kč"
                inputMode="numeric"
                value={form.minOrderCzk}
                error={errors.minOrderCzk}
                helper="Pod touto cenou zboží nabídne web jen osobní vyzvednutí."
                onChange={(e) => set({ minOrderCzk: digits(e.target.value) }, 'minOrderCzk')}
                onBlur={blur('minOrderCzk')}
              />
              <Input label="Poplatek za doručení" unit="Kč" inputMode="numeric" value={form.feeCzk} error={errors.feeCzk} onChange={(e) => set({ feeCzk: digits(e.target.value) }, 'feeCzk')} onBlur={blur('feeCzk')} />
            </div>
            <div className={styles.row2}>
              <Input
                label="Zdarma od"
                unit="Kč"
                inputMode="numeric"
                value={form.freeFromCzk}
                error={errors.freeFromCzk}
                helper="Prázdné = vždy s poplatkem."
                onChange={(e) => set({ freeFromCzk: digits(e.target.value) }, 'freeFromCzk')}
                onBlur={blur('freeFromCzk')}
              />
              <span />
            </div>
          </Card>

          <Card title={<CardTitle title="Čas doručení" sub={pausedSub ? 'Platí, až doručení znovu zapnete.' : 'Zákazník ho vidí na webu u velkých objednávek a v košíku.'} />}>
            <div className={styles.row2}>
              <Select
                label="Objednat nejpozději"
                value={`${form.orderDeadline.daysBefore}|${form.orderDeadline.time}`}
                error={errors.orderDeadline}
                onChange={(e) => set({ orderDeadline: parseRule(e.target.value) }, 'orderDeadline')}
                options={deadlineOptions([1, 2, 3], form.orderDeadline)}
              />
              <Input
                label="Dovezeme do"
                unit="min od začátku zvoleného času"
                inputMode="numeric"
                value={form.windowMinutes}
                error={errors.windowMinutes}
                helper="15–240 minut."
                onChange={(e) => set({ windowMinutes: digits(e.target.value) }, 'windowMinutes')}
                onBlur={blur('windowMinutes')}
              />
            </div>
            <div>
              <Select
                label="Zákazník může doručení zrušit do"
                value={`${form.cancelDeadline.daysBefore}|${form.cancelDeadline.time}`}
                error={errors.cancelDeadline}
                helper="Pak jen telefonem."
                onChange={(e) => set({ cancelDeadline: parseRule(e.target.value) }, 'cancelDeadline')}
                options={deadlineOptions([1, 2, 3], form.cancelDeadline)}
              />
              <p className="t-small t-muted">
                Vyzvednutí: <Link to="/casy-vyzvednuti">Časy vyzvednutí</Link>
              </p>
            </div>
            <div className={styles.row2}>
              <Select
                label="Odpověď na žádost"
                value={form.replyWithinHours}
                error={errors.replyWithinHours}
                helper="Do té doby čeká žádost v Rezervacích."
                onChange={(e) => set({ replyWithinHours: e.target.value }, 'replyWithinHours')}
                options={[...new Set([...REPLY_OPTIONS, Number(form.replyWithinHours)])].sort((a, b) => a - b).map((h) => ({ value: String(h), label: replyLabel(h) }))}
              />
              <span />
            </div>
          </Card>

          <SlotsCard form={form} errors={errors} setForm={setForm} setSlot={setSlot} />
          <ZonesCard form={form} errors={errors} setForm={setForm} setZone={setZone} onLeave={(key) => setTouched((t) => new Set(t).add(`zone:${key}:postcode`).add(`zone:${key}:city`))} />
        </div>

        <div className={styles.column}>
          <Card title={<CardTitle title="Jak to uvidí zákazník" sub={pausedSub ? (savedNow ? 'Teď na úvodní stránce webu' : 'Po uložení, úvodní stránka webu') : 'Blok na úvodní stránce webu'} />}>
            {!pausedSub ? (
              <div className={styles.previewBox}>
                <span className={styles.previewTitle}>
                  <Icon name="local_shipping" />
                  Velké objednávky dovezeme
                </span>
                <dl className={styles.previewList}>
                  <PreviewRow label="Doručení od">{czk(min)}</PreviewRow>
                  <PreviewRow label="Doprava">{feeLabel(fee, free)}</PreviewRow>
                  <PreviewRow label="Kam">{areaLabel(form.zones.filter((z) => !blankZone(z)).length)}</PreviewRow>
                  <PreviewRow label="Objednat">{deadlinePreview(form.orderDeadline)}</PreviewRow>
                  <PreviewRow label="Dovezeme">{`do ${form.windowMinutes || '–'} min od zvoleného času`}</PreviewRow>
                  <PreviewRow label="Potvrzení">{`e-mailem ${replyLabel(Number(form.replyWithinHours))}`}</PreviewRow>
                </dl>
              </div>
            ) : (
              <div className={`${styles.previewBox} ${styles.previewPaused}`}>
                <span className={styles.previewTitle}>
                  <Icon name="cloud_off" />
                  {form.enabled ? 'Doručení je dočasně nedostupné' : 'Doručení teď nenabízíme'}
                </span>
                {form.enabled ? <p>{form.pausedMessage.trim() || DEFAULT_PAUSED_MESSAGE}</p> : null}
                {restart ? <p className="t-body-strong">Znovu vozíme od {dayLong(restart)}</p> : null}
              </div>
            )}
            {!pausedSub ? (
              <>
                <div className={styles.cartBox}>
                  <span className={styles.previewTitle}>
                    <Icon name="shopping_cart" />
                    V košíku pod {czk(min)}
                  </span>
                  <p className="t-secondary">{cartText('below', { min, missing: exampleMissing, replyHours: Number(form.replyWithinHours), resumesOn: null, street })}</p>
                </div>
                <div className={styles.cartBox}>
                  <span className={styles.previewTitle}>
                    <Icon name="shopping_cart" />
                    V košíku od {czk(min)}
                  </span>
                  <p className="t-secondary">{cartText('reached', { min, missing: 0, replyHours: Number(form.replyWithinHours), resumesOn: null, street })}</p>
                </div>
              </>
            ) : (
              <div className={styles.cartBox}>
                <span className={styles.previewTitle}>
                  <Icon name="shopping_cart" />V košíku a v pokladně
                </span>
                <p className="t-secondary">
                  Volba Doručení je vypnutá s textem: „{cartText(webState(form, 0, min), { min, missing: 0, replyHours: Number(form.replyWithinHours), resumesOn: restart, street })}“
                </p>
              </div>
            )}
            {saveFailed ? <p className="t-small t-muted">Web zatím ukazuje uložené hodnoty.</p> : dirty ? <p className="t-small t-muted">Web ukazuje uložené hodnoty, dokud změny neuložíte.</p> : null}
          </Card>
          {!form.paused && saved.week ? (
            <Card title="Tento týden">
              <dl className={styles.previewList}>
                <PreviewRow label="Žádosti o doručení">{String(saved.week.requests)}</PreviewRow>
                <PreviewRow label="Přijato">{String(saved.week.accepted)}</PreviewRow>
                <PreviewRow label="Odmítnuto">{`${saved.week.declined}${saved.week.declined && saved.week.topDeclineReason ? ` (${saved.week.topDeclineReason.toLocaleLowerCase('cs')})` : ''}`}</PreviewRow>
                {saved.week.pending ? <PreviewRow label="Čeká na odpověď">{String(saved.week.pending)}</PreviewRow> : null}
              </dl>
              {saved.week.pending ? (
                <ButtonLink to={REQUESTS_LINK} variant="text">
                  Otevřít žádosti
                </ButtonLink>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>

      <div className={styles.mobileSave}>
        {status}
        {saveButton}
      </div>

      <Dialog
        open={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        title="Odejít bez uložení?"
        footer={
          <>
            <Button variant="secondary" onClick={() => blocker.reset?.()}>
              Zůstat
            </Button>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              Odejít bez uložení
            </Button>
          </>
        }
      >
        <p>Změny v nastavení doručení se ztratí.</p>
      </Dialog>
    </form>
  );
}

function CardTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <span className={styles.cardTitle}>
      {title}
      <span className="t-small t-muted">{sub}</span>
    </span>
  );
}

function PreviewRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.previewRow}>
      <dt className="t-secondary">{label}</dt>
      <dd className="t-body-strong">{children}</dd>
    </div>
  );
}

function FieldError({ children }: { children: ReactNode }) {
  return (
    <span className={styles.noteError}>
      <Icon name="error" size={16} />
      {children}
    </span>
  );
}

type SlotsProps = { form: DeliveryForm; errors: Record<string, string>; setForm: (fn: (f: DeliveryForm) => DeliveryForm) => void; setSlot: (key: string, patch: Partial<SlotForm>) => void };

/** «Časy doručení» (proposal of T-1069 01 §4): 1-hour slots per weekday with a capacity. */
function SlotsCard({ form, errors, setForm, setSlot }: SlotsProps) {
  // One day at a time (same day chips as Časy vyzvednutí); a chip with an error is marked.
  const [day, setDay] = useState<number>(() => form.slots.map((s) => s.weekday).sort()[0] ?? 2);
  const slots = form.slots.filter((s) => s.weekday === day).sort((a, b) => a.start.localeCompare(b.start));
  const dayHasError = (d: number) => form.slots.some((s) => s.weekday === d && errors[`slot:${s.key}`]);
  const add = () =>
    setForm((f) => {
      const last = f.slots.filter((s) => s.weekday === day).sort((a, b) => a.start.localeCompare(b.start)).at(-1);
      const start = last && last.end < '21:00' ? last.end : '09:00';
      const end = `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}:00`;
      return { ...f, slots: [...f.slots, { key: rowKey(), weekday: day, start, end, capacity: last?.capacity ?? '2' }] };
    });
  const timeOpts = (v: string) => [...new Set([...SLOT_TIMES, v])].sort().map((t) => ({ value: t, label: t.replace(/^0/, '') }));
  return (
    <Card
      flush
      title={<CardTitle title="Časy doručení" sub="Zákazník si vybere hodinu. Kapacita = kolik doručení se do ní vejde." />}
      actions={
        <Button variant="secondary" icon="add" onClick={add}>
          Přidat čas
        </Button>
      }
    >
      <div className={styles.dayPicker} role="group" aria-label="Den">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => {
          const n = form.slots.filter((s) => s.weekday === d).length;
          return (
            <button key={d} type="button" aria-pressed={d === day} className={`${styles.dayChip} ${dayHasError(d) ? styles.dayChipError : ''}`} onClick={() => setDay(d)} aria-label={`${WEEKDAY_TITLES[d]}: ${n} ${plural(n, 'čas', 'časy', 'časů')}${dayHasError(d) ? ' (chyba)' : ''}`}>
              {WEEKDAY_SHORT_TITLES[d]}
              <span className={styles.dayCount}>{n}</span>
              {dayHasError(d) ? <Icon name="error" size={16} /> : null}
            </button>
          );
        })}
      </div>
      {slots.length === 0 ? (
        <p className={`${styles.padded} t-muted`}>{form.slots.length === 0 ? 'Žádné časy doručení. Bez nich web doručení nenabídne.' : `${WEEKDAY_TITLES[day]}: nedoručujeme.`}</p>
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <caption className="visually-hidden">Časy doručení – {WEEKDAY_TITLES[day]}</caption>
            <thead>
              <tr>
                <th scope="col">Od</th>
                <th scope="col">Do</th>
                <th scope="col">Kapacita</th>
                <th scope="col">
                  <span className="visually-hidden">Smazat</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {slots.map((s) => {
                const label = `${WEEKDAY_TITLES[s.weekday]} ${timeRange(s)}`;
                const err = errors[`slot:${s.key}`];
                return (
                  <tr key={s.key} className={err ? styles.withError : undefined}>
                    <td>
                      <Select label={`${label}: od`} className={styles.cell} value={s.start} onChange={(e) => setSlot(s.key, { start: e.target.value })} options={timeOpts(s.start)} />
                    </td>
                    <td>
                      <Select label={`${label}: do`} className={styles.cell} value={s.end} onChange={(e) => setSlot(s.key, { end: e.target.value })} options={timeOpts(s.end)} />
                    </td>
                    <td>
                      <Input label={`${label}: kapacita`} className={`${styles.cell} ${styles.capacity}`} unit="doručení" inputMode="numeric" value={s.capacity} invalid={Boolean(err)} onChange={(e) => setSlot(s.key, { capacity: digits(e.target.value) })} />
                      {err ? <FieldError>{err}</FieldError> : null}
                    </td>
                    <td className={styles.removeCell}>
                      <Button variant="text" icon="delete" aria-label={`Smazat čas ${label}`} onClick={() => setForm((f) => ({ ...f, slots: f.slots.filter((x) => x.key !== s.key) }))}>
                        <span className="visually-hidden">Smazat</span>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

type ZonesProps = { form: DeliveryForm; errors: Record<string, string>; setForm: (fn: (f: DeliveryForm) => DeliveryForm) => void; setZone: (key: string, patch: Partial<ZoneForm>) => void; onLeave: (key: string) => void };

/**
 * «Kam vozíme» (T-1176, KV01–KV03, KVM01/02): PSČ + Obec rows. The customer picks one in the cart;
 * fee and «Zdarma od» are the same for all. Rows are checked when left and on save.
 */
function ZonesCard({ form, errors, setForm, setZone, onLeave }: ZonesProps) {
  const add = () => {
    const key = rowKey();
    setForm((f) => ({ ...f, zones: [...f.zones, { key, postcode: '', city: '' }] }));
    window.setTimeout(() => document.getElementById(`zone-${key}-postcode`)?.focus(), 0);
  };
  const count = form.zones.filter((z) => !blankZone(z)).length;
  const badRows = form.zones.filter((z) => errors[`zone:${z.key}:postcode`] || errors[`zone:${z.key}:city`]).length;
  const addButton = (
    <Button variant="secondary" icon="add" onClick={add}>
      Přidat obec
    </Button>
  );
  return (
    <Card
      flush
      title={<CardTitle title="Kam vozíme" sub="Zákazník si v košíku vybere obec z tohoto seznamu. Poplatek a „Zdarma od“ platí pro všechny stejně." />}
      actions={form.zones.length > 0 ? <span className={styles.zonesAddTop}>{addButton}</span> : undefined}
    >
      {form.zones.length === 0 ? (
        <div className={styles.zonesEmpty}>
          <Icon name="local_shipping" size={32} className={styles.zonesEmptyIcon} />
          <p className="t-body-strong">Zatím nevozíte nikam</p>
          <p className="t-secondary">Přidejte první obec s PSČ. Dokud je seznam prázdný, web doručení nenabídne a zákazníci si mohou objednávku jen vyzvednout.</p>
          <Button icon="add" onClick={add}>
            Přidat obec
          </Button>
        </div>
      ) : (
        <>
          <div className={styles.tableScroll}>
            <table className={`${styles.table} ${styles.zonesTable}`}>
              <caption className="visually-hidden">Kam vozíme</caption>
              <thead>
                <tr>
                  <th scope="col" className={styles.zonePostcode}>
                    PSČ
                  </th>
                  <th scope="col">Obec</th>
                  <th scope="col" className={styles.zoneRemove}>
                    <span className="visually-hidden">Smazat</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {form.zones.map((z, i) => {
                  const postcodeError = errors[`zone:${z.key}:postcode`];
                  const cityError = errors[`zone:${z.key}:city`];
                  const name = z.city.trim() || `Obec ${i + 1}`;
                  return (
                    <tr
                      key={z.key}
                      onBlur={(e) => {
                        // Checked when the row is left, not when moving from PSČ to Obec.
                        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) onLeave(z.key);
                      }}
                    >
                      <td className={styles.zonePostcode}>
                        <Input
                          id={`zone-${z.key}-postcode`}
                          label={`${name}: PSČ`}
                          className={styles.cell}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="např. 616 00"
                          value={z.postcode}
                          error={postcodeError}
                          onChange={(e) => setZone(z.key, { postcode: e.target.value.replace(/[^\d ]/g, '').slice(0, 6) })}
                        />
                      </td>
                      <td>
                        <Input
                          label={`${name}: obec`}
                          className={styles.cell}
                          autoComplete="off"
                          placeholder="např. Brno-Žabovřesky"
                          value={z.city}
                          maxLength={80}
                          error={cityError}
                          onChange={(e) => setZone(z.key, { city: e.target.value })}
                        />
                      </td>
                      <td className={styles.zoneRemove}>
                        <Button variant="text" icon="delete" aria-label={`Smazat ${name}`} onClick={() => setForm((f) => ({ ...f, zones: f.zones.filter((x) => x.key !== z.key) }))}>
                          <span className="visually-hidden">Smazat</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={`${styles.zonesFooter} ${badRows > 0 ? styles.zonesFooterError : ''}`} aria-live="polite">
            {badRows > 0 ? zonesErrorFooter(badRows) : zonesFooter(count)}
          </p>
          <div className={styles.zonesAddBottom}>{addButton}</div>
        </>
      )}
    </Card>
  );
}
