import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { useToast } from '../../ui/Toast';
import { useOpeningHours, useSaveSettings, useSettingsGroup } from './api';
import { ABOUT_MAX, BAKERY_FIELDS, bakeryForm, changedValues, fieldCount, joinCs, openingRows, savedLabel, validateBakery, type BakeryKey, type BakeryValues, type GroupResponse } from './model';
import { CardTitle, focusFirstError, LeaveGuard, LoadError, MobileSaveBar, PageAlert, SettingsHeader, SettingsSkeleton, Textarea, versionOf } from './shared';
import styles from './settings.module.css';

const TITLE = 'Pekárna';
const LEAD = 'Název, kontakt a provozovatel. Web a e-maily změny ukážou do minuty.';
const NETWORK = 'Spojení se serverem vypadlo. Vyplněné údaje zůstaly, zkuste to znovu.';
const label = (key: BakeryKey) => BAKERY_FIELDS.find((f) => f.key === key)?.label ?? key;

/** NS01–NS05 / NSM02: name, contact and address, operator, texts for customers; side: where it shows + opening hours. */
export function BakeryPage() {
  const settings = useSettingsGroup('bakery');
  const name = settings.data?.values.shop_name;
  useEffect(() => {
    document.title = name ? `Pekárna · ${name}` : 'Pekárna · Nastavení';
  }, [name]);
  if (settings.isPending) return <SettingsSkeleton title={TITLE} lead={LEAD} label="Načítáme údaje pekárny…" cards={[3, 2, 2, 2]} />;
  if (settings.isError) return <LoadError title={TITLE} lead={LEAD} what="Údaje pekárny" retry={() => void settings.refetch()} retrying={settings.isFetching} />;
  return <BakeryForm key={versionOf(settings.data)} saved={settings.data} />;
}

function BakeryForm({ saved }: { saved: GroupResponse<BakeryValues> }) {
  const initial = useMemo(() => bakeryForm(saved.values), [saved]);
  const [form, setForm] = useState<BakeryValues>(initial);
  const [touched, setTouched] = useState<Set<BakeryKey>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<string, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const save = useSaveSettings('bakery');
  const toast = useToast();
  const changes = changedValues(form, initial);
  const dirty = Object.keys(changes).length > 0;

  const all = { ...validateBakery(form), ...serverErrors } as Partial<Record<BakeryKey, string>>;
  const errors = Object.fromEntries(Object.entries(all).filter(([k]) => submitted || touched.has(k as BakeryKey) || k in serverErrors)) as Partial<Record<BakeryKey, string>>;
  const errorKeys = BAKERY_FIELDS.map((f) => f.key).filter((k) => errors[k]);

  const set = (key: BakeryKey) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    if (key in serverErrors) setServerErrors((errs) => Object.fromEntries(Object.entries(errs).filter(([k]) => k !== key)));
  };
  const blur = (key: BakeryKey) => () => setTouched((t) => new Set(t).add(key));
  const field = (key: BakeryKey) => ({ value: form[key], onChange: set(key), onBlur: blur(key), error: errors[key], maxLength: BAKERY_FIELDS.find((f) => f.key === key)?.max });

  const send = () => {
    setFailed(null);
    save.mutate(changes, {
      onSuccess: () => toast.show({ message: 'Údaje pekárny uloženy. Web je ukáže do minuty.' }),
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'validation_failed') {
          setServerErrors(err.fields);
          setSubmitted(true);
          focusFirstError();
        } else setFailed(err instanceof ApiError && err.status >= 400 && err.status < 500 ? err.message : NETWORK);
      },
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || save.isPending) return;
    setSubmitted(true);
    if (Object.keys(validateBakery(form)).length > 0) {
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
    setFailed(null);
  };

  const state = {
    dirty,
    saving: save.isPending,
    failed: Boolean(failed),
    savedNote: savedLabel(saved.savedAt),
    mobileNote: errorKeys.length ? `Neuložené změny · opravte ${fieldCount(errorKeys.length)}` : undefined,
  };

  return (
    <form className={styles.page} onSubmit={submit} noValidate>
      <SettingsHeader title={TITLE} lead={LEAD} state={state} />
      <div className={styles.columns}>
        <div className={styles.column}>
          {errorKeys.length > 0 && dirty ? (
            <PageAlert
              title={`Opravte ${fieldCount(errorKeys.length)}`}
              action={
                <Button variant="text" onClick={discard}>
                  Vrátit uložené hodnoty
                </Button>
              }
            >
              {joinCs(errorKeys.map(label))}. Ostatní změny zůstaly.
            </PageAlert>
          ) : null}
          {failed ? (
            <PageAlert
              title="Změny se nepodařilo uložit"
              action={
                <Button variant="secondary" onClick={send} loading={save.isPending}>
                  Uložit znovu
                </Button>
              }
            >
              {failed}
            </PageAlert>
          ) : null}

          <Card className={styles.phoneCard} title={<CardTitle title="Základní údaje" sub="Ukazujeme je na webu, v e-mailech a v kalendáři zákazníka." />}>
            <div className={styles.row2}>
              <Input label="Název pekárny" helper="Píšeme ho tak, jak ho zadáte – bez skloňování." autoComplete="organization" required {...field('shop_name')} />
            </div>
            <Textarea
              label="Krátký popis"
              rows={2}
              hint={`Patička webu a e-mailů. Nejvýš ${ABOUT_MAX} znaků (${form.about_short.length}/${ABOUT_MAX}).`}
              {...field('about_short')}
            />
          </Card>

          <Card className={styles.phoneCard} title={<CardTitle title="Kontakt a adresa" sub="Adresu použijeme i jako místo vyzvednutí." />}>
            <div className={styles.row2}>
              <Input label="Ulice a číslo" autoComplete="street-address" {...field('address_street')} />
              <Input label="Město nebo část" autoComplete="address-level2" {...field('address_city')} />
            </div>
            <div className={styles.row2}>
              <Input label="PSČ" inputMode="numeric" autoComplete="postal-code" {...field('address_zip')} />
              <Input label="Telefon" type="tel" autoComplete="tel" {...field('phone')} />
            </div>
            <div className={styles.row2}>
              <Input label="E-mail pro zákazníky" type="email" autoComplete="email" helper="Ukážeme ho na webu. Odpovědi na e-maily chodí sem." {...field('contact_email')} />
            </div>
          </Card>

          <Card className={styles.phoneCard} title={<CardTitle title="Provozovatel" sub="Údaje do obchodních podmínek a zásad ochrany osobních údajů." />}>
            <div className={styles.row2}>
              <Input label="Název nebo jméno provozovatele" {...field('legal_operator')} />
              <Input label="IČO" inputMode="numeric" {...field('legal_ico')} />
            </div>
            <div className={styles.row2}>
              <Input label="DIČ (nepovinné)" {...field('legal_dic')} />
              <Input label="Sídlo" {...field('legal_address')} />
            </div>
          </Card>

          <Card className={styles.phoneCard} title={<CardTitle title="Texty pro zákazníky" />}>
            <div className={styles.row2}>
              <Input label="Platba" helper="Ukážeme v potvrzení rezervace." {...field('payment_note')} />
            </div>
            <Textarea label="Storno podmínky" rows={3} hint="Stejný text ukážeme na webu v košíku a v e-mailu s potvrzením." {...field('cancel_terms_text')} />
          </Card>
        </div>

        <div className={styles.column}>
          <Card className={styles.phoneCard} title="Kde se údaje ukazují">
            <ul className={styles.whereList}>
              <WhereRow icon="language" title="Web" text="Záhlaví, patička, Kontakt, obchodní podmínky" />
              <WhereRow icon="mail" title="E-maily" text="Hlavička, patička, odesílatel" />
              <WhereRow icon="calendar_today" title="Kalendář zákazníka" text="Místo vyzvednutí v pozvánce (.ics)" />
            </ul>
          </Card>
          <OpeningHoursCard />
        </div>
      </div>
      <MobileSaveBar state={state} />
      <LeaveGuard dirty={dirty && !save.isPending} what="Změny v údajích pekárny se ztratí." />
    </form>
  );
}

function WhereRow({ icon, title, text }: { icon: 'language' | 'mail' | 'calendar_today'; title: string; text: string }) {
  return (
    <li className={styles.whereRow}>
      <Icon name={icon} />
      <span className={styles.whereText}>
        <span className="t-body-strong">{title}</span>
        <span className="t-small t-secondary">{text}</span>
      </span>
    </li>
  );
}

/** Read-only summary from the real hours (F01 owns them); hidden while loading or when it can't load. */
function OpeningHoursCard() {
  const hours = useOpeningHours();
  if (!hours.data) return null;
  return (
    <Card className={styles.phoneCard} title="Otevírací doba">
      <dl className={styles.hours}>
        {openingRows(hours.data).map((r) => (
          <div key={r.days} className={styles.hoursRow}>
            <dt>{r.days}</dt>
            <dd>{r.time}</dd>
          </div>
        ))}
      </dl>
      <ButtonLink to="/casy-vyzvednuti" variant="text" className={styles.sideLink}>
        Upravit v Časech vyzvednutí
      </ButtonLink>
    </Card>
  );
}
