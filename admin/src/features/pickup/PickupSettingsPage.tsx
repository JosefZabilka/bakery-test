import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { ClosedDay, PickupSettings } from '../../api/types';
import { longDate, pragueToday, WEEKDAY_SHORT_TITLES, WEEKDAY_TITLES } from '../../lib/format';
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
  CUTOFF_OPTIONS,
  LARGE_CANCEL_OPTIONS,
  mapServerErrors,
  optionsWith,
  ruleKey,
  ruleLabel,
  SELF_CANCEL_OPTIONS,
  timeOptions,
  toForm,
  toPayload,
  validate,
  windowKey,
  type DayForm,
  type PickupForm,
  type WindowForm,
} from './rules';
import styles from './PickupSettingsPage.module.css';

const key = ['settings', 'pickup'] as const;
const hm = (t: string) => t.replace(/^0/, '');

/** F01/F02: opening days and hours, pickup windows with capacity, order rules incl. self-cancel deadlines, closed days. */
export function PickupSettingsPage() {
  const settings = useQuery({ queryKey: key, queryFn: () => api.get<PickupSettings>('/admin/settings/pickup') });
  useEffect(() => {
    document.title = 'Časy vyzvednutí · Pekárna U Lípy';
  }, []);
  if (settings.isPending) {
    return (
      <div className={styles.page}>
        <PageHeader title="Časy vyzvednutí" lead="Kdy si zákazníci můžou rezervaci vyzvednout a do kdy objednávat." actions={<Button icon="check" disabled>Uložit změny</Button>} />
        <div className={styles.columns}>
          <Card title="Otevírací doba">
            <SkeletonRows rows={7} label="Načítáme nastavení…" />
          </Card>
          <Card title="Časová okna pro vyzvednutí">
            <SkeletonRows rows={5} />
          </Card>
        </div>
      </div>
    );
  }
  if (settings.isError) {
    return (
      <div className={styles.page}>
        <PageHeader title="Časy vyzvednutí" lead="Kdy si zákazníci můžou rezervaci vyzvednout a do kdy objednávat." />
        <div className={styles.errorRow}>
          <Alert title="Časy vyzvednutí se nepodařilo načíst">Zkontrolujte připojení k internetu. Web dál používá naposledy uložené časy.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void settings.refetch()} loading={settings.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      </div>
    );
  }
  return <SettingsForm key={settings.dataUpdatedAt} saved={settings.data} />;
}

function SettingsForm({ saved }: { saved: PickupSettings }) {
  const initial = useMemo(() => toForm(saved), [saved]);
  const [form, setForm] = useState<PickupForm>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const openDays = form.days.filter((d) => d.open).map((d) => d.weekday);
  const [windowDay, setWindowDay] = useState<number>(openDays[0] ?? 1);
  const qc = useQueryClient();
  const toast = useToast();
  const dirty = JSON.stringify(toPayload(form).body) !== JSON.stringify(toPayload(initial).body);

  const save = useMutation({
    mutationFn: (body: unknown) => api.put<PickupSettings>('/admin/settings/pickup', body),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      void qc.invalidateQueries({ queryKey: ['public'] });
      toast.show({ message: 'Časy vyzvednutí uloženy. Na webu budou do minuty.' });
    },
  });

  // Unsaved changes: ask before leaving the page or closing the tab.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !save.isPending && currentLocation.pathname !== nextLocation.pathname);
  useBeforeUnload((e) => {
    if (dirty) e.preventDefault();
  });

  const setDay = (weekday: number, patch: Partial<DayForm>) => setForm((f) => ({ ...f, days: f.days.map((d) => (d.weekday === weekday ? { ...d, ...patch } : d)) }));
  const setWindow = (weekday: number, wKey: string, patch: Partial<WindowForm>) =>
    setForm((f) => ({ ...f, days: f.days.map((d) => (d.weekday === weekday ? { ...d, windows: d.windows.map((w) => (w.key === wKey ? { ...w, ...patch } : w)) } : d)) }));
  const setRules = (patch: Partial<PickupForm['rules']>) => setForm((f) => ({ ...f, rules: { ...f.rules, ...patch } }));

  const dayOfKey = (k: string) => form.days.find((d) => d.windows.some((w) => k.startsWith(w.key)) || k === `day${d.weekday}`)?.weekday;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const found = validate(form);
    setErrors(found);
    const show = (errs: Record<string, string>) => {
      // Jump to the first weekday with a window error, so it is visible.
      const day = Object.keys(errs).map(dayOfKey).find((d) => d !== undefined);
      if (day !== undefined) setWindowDay(day);
    };
    if (Object.keys(found).length > 0) {
      show(found);
      return;
    }
    const { body, order } = toPayload(form);
    save.mutate(body, {
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'validation_failed') {
          const mapped = mapServerErrors(err.fields, order);
          setErrors(mapped);
          show(mapped);
        } else setSaveError(err instanceof ApiError && err.status !== 0 && err.status < 500 ? err.message : 'Server neodpověděl. Zadané údaje zůstaly, zkuste uložit znovu.');
      },
    });
  };
  const discard = () => {
    setForm(initial);
    setErrors({});
    setSaveError(null);
  };

  const selfOptions = optionsWith(SELF_CANCEL_OPTIONS, form.rules.selfCancel);
  const largeOptions = optionsWith(LARGE_CANCEL_OPTIONS, form.rules.largeSelfCancel);
  const largeOrder = saved.rules.largeOrder;
  const shownDay = form.days.find((d) => d.weekday === windowDay && d.open) ?? form.days.find((d) => d.open);
  const dayHasError = (d: DayForm) => Boolean(errors[`day${d.weekday}`]) || d.windows.some((w) => errors[w.key] || errors[`${w.key}.capacity`]);

  return (
    <form className={styles.page} onSubmit={submit} noValidate>
      <PageHeader
        title="Časy vyzvednutí"
        lead="Kdy si zákazníci můžou rezervaci vyzvednout a do kdy objednávat."
        actions={
          dirty ? undefined : (
            <Button type="submit" icon="check" disabled>
              Uložit změny
            </Button>
          )
        }
      />
      {dirty ? (
        <div className={styles.unsaved} role="region" aria-label="Neuložené změny">
          <Icon name="info" />
          <span className={styles.unsavedText}>Máte neuložené změny</span>
          <Button variant="secondary" onClick={discard} disabled={save.isPending}>
            Zahodit
          </Button>
          <Button type="submit" icon="check" loading={save.isPending}>
            Uložit změny
          </Button>
        </div>
      ) : null}
      {saveError ? <Alert title="Změny se neuložily">{saveError}</Alert> : null}

      <div className={styles.columns}>
        <div className={styles.column}>
          <Card title={<CardTitle title="Otevírací doba" sub="Ve zavřené dny nejde rezervovat." />} flush>
            <table className={styles.table}>
              <caption className="visually-hidden">Otevírací doba</caption>
              <thead>
                <tr>
                  <th scope="col">Den</th>
                  <th scope="col">Otevřeno</th>
                  <th scope="col">Od</th>
                  <th scope="col">Do</th>
                </tr>
              </thead>
              <tbody>
                {form.days.map((d) => (
                  <tr key={d.weekday}>
                    <th scope="row" className={d.open ? undefined : styles.closedDay}>
                      {WEEKDAY_TITLES[d.weekday]}
                    </th>
                    <td>
                      <Toggle
                        checked={d.open}
                        hideLabel
                        label={`${WEEKDAY_TITLES[d.weekday]}: otevřeno`}
                        onChange={(open) => setDay(d.weekday, { open, windows: open && d.windows.length === 0 ? [{ key: windowKey(), start: d.from, end: d.to, capacity: '10' }] : d.windows })}
                      />
                    </td>
                    {d.open ? (
                      <>
                        <td>
                          <TimeSelect label={`${WEEKDAY_TITLES[d.weekday]}: od`} value={d.from} invalid={Boolean(errors[`day${d.weekday}`])} onChange={(from) => setDay(d.weekday, { from })} />
                        </td>
                        <td>
                          <TimeSelect label={`${WEEKDAY_TITLES[d.weekday]}: do`} value={d.to} invalid={Boolean(errors[`day${d.weekday}`])} onChange={(to) => setDay(d.weekday, { to })} />
                          {errors[`day${d.weekday}`] ? <FieldError>{errors[`day${d.weekday}`]}</FieldError> : null}
                        </td>
                      </>
                    ) : (
                      <td colSpan={2} className="t-muted">
                        Zavřeno
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <ClosedDays />
        </div>

        <div className={styles.column}>
          <Card
            title={<CardTitle title="Časová okna pro vyzvednutí" sub="Kapacita = kolik rezervací se vejde do jednoho okna." />}
            actions={
              shownDay ? (
                <Button
                  variant="secondary"
                  icon="add"
                  onClick={() => {
                    const last = shownDay.windows[shownDay.windows.length - 1];
                    const start = last?.end ?? shownDay.from;
                    setDay(shownDay.weekday, { windows: [...shownDay.windows, { key: windowKey(), start, end: start < shownDay.to ? shownDay.to : start, capacity: last?.capacity ?? '10' }] });
                  }}
                >
                  Přidat okno
                </Button>
              ) : undefined
            }
            flush
          >
            {shownDay ? (
              <>
                <div className={styles.dayPicker} role="group" aria-label="Den">
                  {form.days
                    .filter((d) => d.open)
                    .map((d) => (
                      <button key={d.weekday} type="button" aria-pressed={d.weekday === shownDay.weekday} className={`${styles.dayChip} ${dayHasError(d) ? styles.dayChipError : ''}`} onClick={() => setWindowDay(d.weekday)} aria-label={`${WEEKDAY_TITLES[d.weekday]}${dayHasError(d) ? ' (chyba)' : ''}`}>
                        {WEEKDAY_SHORT_TITLES[d.weekday]}
                        {dayHasError(d) ? <Icon name="error" size={16} /> : null}
                      </button>
                    ))}
                  <Button
                    variant="text"
                    className={styles.copy}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        days: f.days.map((d) => (d.open && d.weekday !== shownDay.weekday ? { ...d, windows: shownDay.windows.map((w) => ({ ...w, key: windowKey(), id: d.windows.find((x) => x.start === w.start && x.end === w.end)?.id })) } : d)),
                      }))
                    }
                  >
                    Použít pro všechny otevřené dny
                  </Button>
                </div>
                <table className={styles.table}>
                  <caption className="visually-hidden">Časová okna – {WEEKDAY_TITLES[shownDay.weekday]}</caption>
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
                    {shownDay.windows.map((w) => (
                      <Fragment key={w.key}>
                      <tr className={errors[w.key] ? styles.withError : undefined}>
                        <td>
                          <TimeSelect label={`${WEEKDAY_TITLES[shownDay.weekday]}: okno od`} value={w.start} invalid={Boolean(errors[w.key])} onChange={(start) => setWindow(shownDay.weekday, w.key, { start })} />
                        </td>
                        <td>
                          <TimeSelect label={`${WEEKDAY_TITLES[shownDay.weekday]}: okno do`} value={w.end} invalid={Boolean(errors[w.key])} onChange={(end) => setWindow(shownDay.weekday, w.key, { end })} />
                        </td>
                        <td>
                          <Input
                            label={`${WEEKDAY_TITLES[shownDay.weekday]} ${hm(w.start)} – ${hm(w.end)}: kapacita`}
                            className={styles.capacity}
                            unit="rezervací"
                            inputMode="numeric"
                            value={w.capacity}
                            error={errors[`${w.key}.capacity`]}
                            onChange={(e) => setWindow(shownDay.weekday, w.key, { capacity: e.target.value.replace(/\D/g, '') })}
                          />
                        </td>
                        <td className={styles.removeCell}>
                          <Button variant="text" icon="delete" aria-label={`Smazat okno ${hm(w.start)} – ${hm(w.end)}`} onClick={() => setDay(shownDay.weekday, { windows: shownDay.windows.filter((x) => x.key !== w.key) })}>
                            <span className="visually-hidden">Smazat</span>
                          </Button>
                        </td>
                      </tr>
                      {errors[w.key] ? (
                        <tr className={styles.errorLine}>
                          <td colSpan={4}>
                            <FieldError>{errors[w.key]}</FieldError>
                          </td>
                        </tr>
                      ) : null}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
                {errors[`day${shownDay.weekday}`] && shownDay.windows.length === 0 ? <p className={styles.padded}><FieldError>{errors[`day${shownDay.weekday}`]}</FieldError></p> : null}
              </>
            ) : (
              <p className={`${styles.padded} t-muted`}>Všechny dny máte zavřeno. Otevřete aspoň jeden den v Otevírací době.</p>
            )}
          </Card>

          <Card title="Pravidla objednávek">
            <div className={styles.row2}>
              <Select
                label="Uzávěrka"
                helper="Potom se rezervace na další den zavřou."
                value={form.rules.cutoffTime}
                error={errors.cutoffTime}
                onChange={(e) => setRules({ cutoffTime: e.target.value })}
                options={[...new Set([...CUTOFF_OPTIONS, form.rules.cutoffTime])].sort().map((t) => ({ value: t, label: `${hm(t)} předchozího dne` }))}
              />
              <Input label="Rezervace dopředu" unit="dní" inputMode="numeric" value={form.rules.daysAhead} error={errors.daysAhead} onChange={(e) => setRules({ daysAhead: e.target.value.replace(/\D/g, '') })} />
            </div>
            <div className={styles.toggleRow}>
              <Toggle checked={form.rules.selfCancelEnabled} onChange={(v) => setRules({ selfCancelEnabled: v })} label="Zákazník může objednávku zrušit sám" hideLabel />
              <span className={styles.toggleText}>
                <span className="t-body-strong">Zákazník může objednávku zrušit sám</span>
                <span className="t-small t-muted">Na webu odkazem z e-mailu, bez přihlášení. Položky se vrátí do limitu.</span>
              </span>
            </div>
            {form.rules.selfCancelEnabled ? (
              <fieldset className={styles.fieldset}>
                <legend className="t-label">Lhůty zrušení zákazníkem</legend>
                <div className={styles.row2}>
                  <Select
                    label="Zrušit sám může do"
                    helper="Běžné objednávky. Pak jen telefonem."
                    value={ruleKey(form.rules.selfCancel)}
                    error={errors.selfCancel}
                    onChange={(e) => setRules({ selfCancel: selfOptions.find((o) => ruleKey(o) === e.target.value) ?? form.rules.selfCancel })}
                    options={selfOptions.map((o) => ({ value: ruleKey(o), label: ruleLabel(o) }))}
                  />
                  <Select
                    label="Velké objednávky zrušit do"
                    helper={`Velká = od ${largeOrder.minQty} ks nebo ${new Intl.NumberFormat('cs-CZ').format(largeOrder.minTotalCzk)} Kč.`}
                    value={ruleKey(form.rules.largeSelfCancel)}
                    error={errors.largeSelfCancel}
                    onChange={(e) => setRules({ largeSelfCancel: largeOptions.find((o) => ruleKey(o) === e.target.value) ?? form.rules.largeSelfCancel })}
                    options={largeOptions.map((o) => ({ value: ruleKey(o), label: ruleLabel(o) }))}
                  />
                </div>
              </fieldset>
            ) : null}
            <p className="t-small t-muted">Změna lhůt platí jen pro nové objednávky. Ty, které už máte, si nechají lhůtu, se kterou vznikly.</p>
          </Card>
        </div>
      </div>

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

function CardTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <span className={styles.cardTitle}>
      {title}
      <span className="t-small t-muted">{sub}</span>
    </span>
  );
}

function TimeSelect({ label, value, onChange, invalid }: { label: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <span className={`${styles.timeWrap} ${invalid ? styles.invalid : ''}`}>
      <select aria-label={label} aria-invalid={invalid || undefined} value={value} onChange={(e) => onChange(e.target.value)} className={styles.time}>
        {timeOptions(value).map((t) => (
          <option key={t} value={t}>
            {hm(t)}
          </option>
        ))}
      </select>
      <Icon name="keyboard_arrow_down" className={styles.chevron} />
    </span>
  );
}

function FieldError({ children }: { children: ReactNode }) {
  return (
    <span className={styles.error}>
      <Icon name="error" size={16} />
      {children}
    </span>
  );
}

/** «Výjimečně zavřeno»: add a day inline (date + reason), remove with undo. Existing reservations are not cancelled. */
function ClosedDays() {
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ['settings', 'closed-days'], queryFn: async () => (await api.get<{ closedDays: ClosedDay[] }>('/admin/closed-days')).closedDays });
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [warning, setWarning] = useState<string | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['settings', 'closed-days'] });
    void qc.invalidateQueries({ queryKey: ['public'] });
  };
  const add = useMutation({ mutationFn: (body: { date: string; note: string | null }) => api.post<{ closedDay: ClosedDay }>('/admin/closed-days', body), onSuccess: refresh });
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
          setAdding(false);
          if ((closedDay.reservations ?? 0) > 0) setWarning(`Na ${longDate(closedDay.date)} už je ${closedDay.reservations} rezervací. Nezrušily se – zrušte je nebo přesuňte a dejte zákazníkům vědět.`);
          toast.show({ message: `${longDate(closedDay.date)}: zavřeno.` });
        },
        onError: (e) => setFields(e instanceof ApiError && e.code === 'validation_failed' ? e.fields : { date: e instanceof ApiError ? e.message : 'Den se nepodařilo přidat.' }),
      },
    );
  };

  return (
    <Card
      title="Výjimečně zavřeno"
      flush
      actions={
        <Button variant="secondary" icon="add" onClick={() => setAdding(true)} disabled={adding}>
          Přidat den
        </Button>
      }
    >
      {warning ? (
        <div className={styles.padded}>
          <Alert tone="warning" title="Pozor na existující rezervace">
            {warning}
          </Alert>
        </div>
      ) : null}
      {list.isPending ? (
        <div className={styles.padded}>
          <SkeletonRows rows={2} />
        </div>
      ) : list.isError ? (
        <div className={styles.padded}>
          <Alert title="Zavřené dny se nepodařilo načíst">
            <Button variant="text" icon="refresh" onClick={() => void list.refetch()}>
              Zkusit znovu
            </Button>
          </Alert>
        </div>
      ) : (
        <table className={styles.table}>
          <caption className="visually-hidden">Výjimečně zavřené dny</caption>
          <thead>
            <tr>
              <th scope="col">Datum</th>
              <th scope="col">Důvod</th>
              <th scope="col">
                <span className="visually-hidden">Smazat</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((d) => (
              <tr key={d.date}>
                <td>
                  {Number(d.date.slice(8))}. {Number(d.date.slice(5, 7))}. {d.date.slice(0, 4)}
                </td>
                <td>
                  {d.note ?? <span className="t-muted">–</span>}
                  {d.reservations ? <span className={styles.warnText}> · {d.reservations} rezervací</span> : null}
                </td>
                <td className={styles.removeCell}>
                  <Button
                    variant="text"
                    icon="delete"
                    aria-label={`Smazat zavřený den ${longDate(d.date)}`}
                    loading={remove.isPending && remove.variables === d.date}
                    onClick={() =>
                      remove.mutate(d.date, {
                        onSuccess: () => toast.show({ message: `${longDate(d.date)}: zase otevřeno.`, actionLabel: 'Vrátit', onAction: () => add.mutate({ date: d.date, note: d.note }) }),
                      })
                    }
                  >
                    <span className="visually-hidden">Smazat</span>
                  </Button>
                </td>
              </tr>
            ))}
            {adding ? (
              <tr className={styles.newRow}>
                <td>
                  <input type="date" aria-label="Datum" className={`${styles.dateInput} ${fields.date ? styles.invalidInput : ''}`} min={pragueToday()} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={fields.date ? true : undefined} />
                  {fields.date ? <FieldError>{fields.date}</FieldError> : null}
                </td>
                <td>
                  <span className={styles.newReason}>
                    <Input label="Důvod" className={styles.reasonInput} placeholder="Například Dovolená" value={note} maxLength={200} error={fields.note} onChange={(e) => setNote(e.target.value)} />
                    <Button variant="secondary" onClick={submit} loading={add.isPending}>
                      Přidat
                    </Button>
                  </span>
                </td>
                <td className={styles.removeCell}>
                  <Button
                    variant="text"
                    icon="close"
                    aria-label="Zrušit přidání"
                    onClick={() => {
                      setAdding(false);
                      setFields({});
                    }}
                  >
                    <span className="visually-hidden">Zrušit</span>
                  </Button>
                </td>
              </tr>
            ) : null}
            {list.data.length === 0 && !adding ? (
              <tr>
                <td colSpan={3} className="t-muted">
                  Žádné výjimečně zavřené dny.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      )}
      {remove.isError ? (
        <div className={styles.padded}>
          <Alert title="Den se nepodařilo smazat">{remove.error.message}</Alert>
        </div>
      ) : null}
    </Card>
  );
}
