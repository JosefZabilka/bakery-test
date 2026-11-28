import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { ClosedDay, PickupSettings } from '../../api/types';
import { longDate, pragueToday, WEEKDAY_TITLES } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import {
  LARGE_CANCEL_OPTIONS,
  mapServerErrors,
  optionsWith,
  ruleKey,
  ruleLabel,
  SELF_CANCEL_OPTIONS,
  toForm,
  toPayload,
  validate,
  windowKey,
  type DayForm,
  type PickupForm,
} from './rules';
import styles from './PickupSettingsPage.module.css';

const key = ['settings', 'pickup'] as const;

/** F01/F02: opening days and hours, pickup windows with capacity, order rules incl. self-cancel deadlines, closed days. */
export function PickupSettingsPage() {
  const settings = useQuery({ queryKey: key, queryFn: () => api.get<PickupSettings>('/admin/settings/pickup') });
  useEffect(() => {
    document.title = 'Časy vyzvednutí · Pekárna U Lípy';
  }, []);
  return (
    <div className={styles.page}>
      <PageHeader title="Časy vyzvednutí" lead="Kdy si zákazníci můžou rezervace vyzvednout a do kdy objednávat. Platí pro web i telefonické rezervace." />
      {settings.isPending ? (
        <SkeletonRows rows={10} label="Načítáme nastavení…" />
      ) : settings.isError ? (
        <Alert title="Nastavení se nepodařilo načíst">
          {settings.error.message}{' '}
          <Button variant="text" icon="refresh" onClick={() => void settings.refetch()} loading={settings.isFetching}>
            Zkusit znovu
          </Button>
        </Alert>
      ) : (
        <>
          <SettingsForm key={settings.dataUpdatedAt} saved={settings.data} />
          {/* Below the form only once it is there, so the card doesn't jump (CLS). */}
          <ClosedDays />
        </>
      )}
    </div>
  );
}

function SettingsForm({ saved }: { saved: PickupSettings }) {
  const initial = useMemo(() => toForm(saved), [saved]);
  const [form, setForm] = useState<PickupForm>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const dirty = JSON.stringify(toPayload(form).body) !== JSON.stringify(toPayload(initial).body);

  const save = useMutation({
    mutationFn: (body: unknown) => api.put<PickupSettings>('/admin/settings/pickup', body),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      void qc.invalidateQueries({ queryKey: ['public'] });
      toast.show({ message: 'Časy vyzvednutí uloženy. Web je ukazuje hned.' });
    },
  });

  // Unsaved changes: ask before leaving the page or closing the tab.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !save.isPending && currentLocation.pathname !== nextLocation.pathname);
  useBeforeUnload((e) => {
    if (dirty) e.preventDefault();
  });

  const setDay = (weekday: number, patch: Partial<DayForm>) => setForm((f) => ({ ...f, days: f.days.map((d) => (d.weekday === weekday ? { ...d, ...patch } : d)) }));
  const setWindow = (weekday: number, wKey: string, patch: Partial<DayForm['windows'][number]>) =>
    setForm((f) => ({ ...f, days: f.days.map((d) => (d.weekday === weekday ? { ...d, windows: d.windows.map((w) => (w.key === wKey ? { ...w, ...patch } : w)) } : d)) }));
  const setRules = (patch: Partial<PickupForm['rules']>) => setForm((f) => ({ ...f, rules: { ...f.rules, ...patch } }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const { body, order } = toPayload(form);
    save.mutate(body, {
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'validation_failed') setErrors(mapServerErrors(err.fields, order));
        else setSaveError(err instanceof ApiError ? err.message : 'Uložení se nepovedlo.');
      },
    });
  };

  const errorCount = Object.keys(errors).length;
  const selfOptions = optionsWith(SELF_CANCEL_OPTIONS, form.rules.selfCancel);
  const largeOptions = optionsWith(LARGE_CANCEL_OPTIONS, form.rules.largeSelfCancel);
  const largeOrder = saved.rules.largeOrder;

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {errorCount > 0 ? (
        <Alert title={errorCount === 1 ? 'Opravte 1 pole, pak půjde uložit' : `Opravte ${errorCount} ${errorCount < 5 ? 'pole' : 'polí'}, pak půjde uložit`}>
          Chybná pole jsou zvýrazněná červeně.
        </Alert>
      ) : null}
      {saveError ? (
        <Alert title="Uložení se nepovedlo">
          {saveError} Vaše změny zůstaly ve formuláři.
        </Alert>
      ) : null}

      <Card title="Otevírací doba a časy vyzvednutí" flush>
        <ul className={styles.days}>
          {form.days.map((d) => (
            <li key={d.weekday} className={styles.day}>
              <div className={styles.dayHead}>
                <Toggle checked={d.open} onChange={(open) => setDay(d.weekday, { open, windows: open && d.windows.length === 0 ? [{ key: windowKey(), start: d.from, end: d.to, capacity: '10' }] : d.windows })} label={WEEKDAY_TITLES[d.weekday] ?? ''} />
                {d.open ? (
                  <div className={styles.hours}>
                    <label className={styles.timeLabel}>
                      <span className="visually-hidden">{WEEKDAY_TITLES[d.weekday]}: otevíráme od</span>
                      <input type="time" className={styles.time} value={d.from} onChange={(e) => setDay(d.weekday, { from: e.target.value })} aria-invalid={errors[`day${d.weekday}`] ? true : undefined} />
                    </label>
                    <span aria-hidden="true">–</span>
                    <label className={styles.timeLabel}>
                      <span className="visually-hidden">{WEEKDAY_TITLES[d.weekday]}: zavíráme v</span>
                      <input type="time" className={styles.time} value={d.to} onChange={(e) => setDay(d.weekday, { to: e.target.value })} aria-invalid={errors[`day${d.weekday}`] ? true : undefined} />
                    </label>
                  </div>
                ) : (
                  <span className="t-secondary">Zavřeno</span>
                )}
              </div>
              {errors[`day${d.weekday}`] ? <FieldError>{errors[`day${d.weekday}`]}</FieldError> : null}
              {d.open ? (
                <div className={styles.windows}>
                  <span className="t-small t-secondary">Časy vyzvednutí · max. rezervací</span>
                  {d.windows.map((w) => (
                    <div key={w.key} className={styles.windowRow}>
                      <div className={`${styles.window} ${errors[w.key] ? styles.invalid : ''}`}>
                        <input type="time" className={styles.time} aria-label={`${WEEKDAY_TITLES[d.weekday]}: čas od`} value={w.start} onChange={(e) => setWindow(d.weekday, w.key, { start: e.target.value })} aria-invalid={errors[w.key] ? true : undefined} />
                        <span aria-hidden="true">–</span>
                        <input type="time" className={styles.time} aria-label={`${WEEKDAY_TITLES[d.weekday]}: čas do`} value={w.end} onChange={(e) => setWindow(d.weekday, w.key, { end: e.target.value })} aria-invalid={errors[w.key] ? true : undefined} />
                        <input
                          className={`${styles.capacity} ${errors[`${w.key}.capacity`] ? styles.invalidInput : ''}`}
                          inputMode="numeric"
                          aria-label={`${WEEKDAY_TITLES[d.weekday]} ${w.start}–${w.end}: max. rezervací`}
                          value={w.capacity}
                          onChange={(e) => setWindow(d.weekday, w.key, { capacity: e.target.value.replace(/\D/g, '') })}
                          aria-invalid={errors[`${w.key}.capacity`] ? true : undefined}
                        />
                        <Button variant="text" icon="close" aria-label={`Odebrat čas ${w.start}–${w.end}`} onClick={() => setDay(d.weekday, { windows: d.windows.filter((x) => x.key !== w.key) })}>
                          <span className="visually-hidden">Odebrat</span>
                        </Button>
                      </div>
                      {errors[w.key] ? <FieldError>{errors[w.key]}</FieldError> : null}
                      {errors[`${w.key}.capacity`] ? <FieldError>{errors[`${w.key}.capacity`]}</FieldError> : null}
                    </div>
                  ))}
                  <Button
                    variant="text"
                    icon="add"
                    onClick={() => {
                      const last = d.windows[d.windows.length - 1];
                      const start = last?.end ?? d.from;
                      setDay(d.weekday, { windows: [...d.windows, { key: windowKey(), start, end: start < d.to ? d.to : start, capacity: last?.capacity ?? '10' }] });
                    }}
                  >
                    Přidat čas
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Pravidla objednávek">
        <div className={styles.rules}>
          <Input label="Objednávky přijímáme do" helper="Předchozího dne. Pak už pečeme podle seznamu." type="time" value={form.rules.cutoffTime} error={errors.cutoffTime} onChange={(e) => setRules({ cutoffTime: e.target.value })} />
          <Input label="Objednat jde dopředu nejvýš" unit="dní" inputMode="numeric" value={form.rules.daysAhead} error={errors.daysAhead} onChange={(e) => setRules({ daysAhead: e.target.value.replace(/\D/g, '') })} />
        </div>
        <div className={styles.selfCancel}>
          <Toggle checked={form.rules.selfCancelEnabled} onChange={(v) => setRules({ selfCancelEnabled: v })} label="Zákazník může objednávku zrušit sám" />
          <p className="t-small t-secondary">Přes odkaz v potvrzovacím e-mailu, bez volání do prodejny. Po lhůtě už jen po telefonu.</p>
          {form.rules.selfCancelEnabled ? (
            <div className={styles.rules}>
              <Select
                label="Zrušit sám může do"
                value={ruleKey(form.rules.selfCancel)}
                error={errors.selfCancel}
                onChange={(e) => setRules({ selfCancel: selfOptions.find((o) => ruleKey(o) === e.target.value) ?? form.rules.selfCancel })}
                options={selfOptions.map((o) => ({ value: ruleKey(o), label: ruleLabel(o) }))}
              />
              <Select
                label="Velké objednávky zrušit do"
                helper={`Velká objednávka = od ${largeOrder.minQty} ks nebo ${new Intl.NumberFormat('cs-CZ').format(largeOrder.minTotalCzk)} Kč.`}
                value={ruleKey(form.rules.largeSelfCancel)}
                error={errors.largeSelfCancel}
                onChange={(e) => setRules({ largeSelfCancel: largeOptions.find((o) => ruleKey(o) === e.target.value) ?? form.rules.largeSelfCancel })}
                options={largeOptions.map((o) => ({ value: ruleKey(o), label: ruleLabel(o) }))}
              />
            </div>
          ) : null}
          <Alert tone="info" title="Změna platí jen pro nové objednávky">
            Objednávky, které už máte, si nechají lhůtu, se kterou vznikly.
          </Alert>
        </div>
      </Card>

      {dirty ? (
        <div className={styles.unsaved} role="region" aria-label="Neuložené změny">
          <span>
            <Icon name="info" /> Máte neuložené změny
          </span>
          <div className={styles.unsavedActions}>
            <Button
              variant="text"
              className={styles.onInverse}
              onClick={() => {
                setForm(initial);
                setErrors({});
                setSaveError(null);
              }}
              disabled={save.isPending}
            >
              Vrátit uložené hodnoty
            </Button>
            <Button type="submit" loading={save.isPending}>
              {saveError ? 'Uložit znovu' : 'Uložit změny'}
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog
        open={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        title="Odejít bez uložení?"
        footer={
          <>
            <Button variant="secondary" onClick={() => blocker.reset?.()}>
              Zůstat a uložit
            </Button>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              Zahodit změny
            </Button>
          </>
        }
      >
        <p>Změny časů vyzvednutí nejsou uložené. Když odejdete, zahodí se.</p>
      </Dialog>
    </form>
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p className={styles.error}>
      <Icon name="error" size={16} />
      {children}
    </p>
  );
}

/** Exceptional closed days (holidays): add with a note, remove with undo. Existing reservations are not cancelled. */
function ClosedDays() {
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ['settings', 'closed-days'], queryFn: async () => (await api.get<{ closedDays: ClosedDay[] }>('/admin/closed-days')).closedDays });
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [warning, setWarning] = useState<string | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['settings', 'closed-days'] });
    void qc.invalidateQueries({ queryKey: ['public'] });
  };
  const add = useMutation({
    mutationFn: (body: { date: string; note: string | null }) => api.post<{ closedDay: ClosedDay }>('/admin/closed-days', body),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (d: string) => api.delete<unknown>(`/admin/closed-days/${d}`), onSuccess: refresh });

  const submit = () => {
    setWarning(null);
    if (!date) {
      setFields({ date: 'Vyberte den.' });
      return;
    }
    setFields({});
    add.mutate(
      { date, note: note.trim() || null },
      {
        onSuccess: ({ closedDay }) => {
          setDate('');
          setNote('');
          if ((closedDay.reservations ?? 0) > 0) setWarning(`Na ${longDate(closedDay.date)} už máte ${closedDay.reservations} rezervací. Nezrušily se, dejte zákazníkům vědět.`);
          toast.show({ message: `${longDate(closedDay.date)}: zavřeno` });
        },
        onError: (e) => setFields(e instanceof ApiError && e.code === 'validation_failed' ? e.fields : { date: e instanceof ApiError ? e.message : 'Den se nepodařilo přidat.' }),
      },
    );
  };

  return (
    <Card title="Výjimečně zavřeno">
      <p className="t-small t-secondary">Svátky, dovolená. Web na tyto dny nenabídne vyzvednutí.</p>
      {warning ? <Alert tone="warning" title="Pozor na existující rezervace">{warning}</Alert> : null}
      {list.isPending ? (
        <SkeletonRows rows={2} />
      ) : list.isError ? (
        <Alert title="Zavřené dny se nepodařilo načíst">
          <Button variant="text" icon="refresh" onClick={() => void list.refetch()}>
            Zkusit znovu
          </Button>
        </Alert>
      ) : list.data.length === 0 ? (
        <p className="t-secondary">Žádné výjimečně zavřené dny.</p>
      ) : (
        <ul className={styles.closedList}>
          {list.data.map((d) => (
            <li key={d.date}>
              <span className="t-body-strong">{longDate(d.date)}</span>
              <span className="t-secondary">{d.note ?? ''}</span>
              {d.reservations ? <span className={styles.warnText}>{d.reservations} rezervací</span> : <span />}
              <Button
                variant="text"
                icon="close"
                aria-label={`Zrušit zavřeno ${longDate(d.date)}`}
                loading={remove.isPending && remove.variables === d.date}
                onClick={() =>
                  remove.mutate(d.date, {
                    onSuccess: () => toast.show({ message: `${longDate(d.date)}: zase otevřeno`, actionLabel: 'Vrátit', onAction: () => add.mutate({ date: d.date, note: d.note }) }),
                  })
                }
              >
                Odebrat
              </Button>
            </li>
          ))}
        </ul>
      )}
      {remove.isError ? <Alert title="Den se nepodařilo odebrat">{remove.error.message}</Alert> : null}
      <div className={styles.addClosed}>
        <label className={styles.dateField}>
          <span className="t-label">Den</span>
          <input type="date" className={`${styles.time} ${fields.date ? styles.invalidInput : ''}`} min={pragueToday()} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={fields.date ? true : undefined} />
        </label>
        <Input label="Poznámka (nepovinné)" placeholder="Např. Vánoce" value={note} maxLength={200} error={fields.note} onChange={(e) => setNote(e.target.value)} />
        <Button variant="secondary" icon="add" onClick={submit} loading={add.isPending} className={styles.addButton}>
          Přidat zavřený den
        </Button>
      </div>
      {fields.date ? <FieldError>{fields.date}</FieldError> : null}
    </Card>
  );
}
