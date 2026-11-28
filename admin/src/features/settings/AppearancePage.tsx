import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { plural } from '../../lib/format';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { useToast } from '../../ui/Toast';
import { useMediaUpload, useSaveSettings, useSettingsGroup, type MediaKey } from './api';
import {
  ALT_MAX,
  changedValues,
  colorError,
  contrastOnWhite,
  fileLabel,
  isHex,
  joinCs,
  MIN_CONTRAST,
  preUploadError,
  ratioLabel,
  savedLabel,
  SWATCHES,
  type AppearanceValues,
  type GroupResponse,
} from './model';
import { CardTitle, focusFirstError, LeaveGuard, LoadError, MobileSaveBar, PageAlert, SettingsHeader, SettingsSkeleton, versionOf } from './shared';
import styles from './settings.module.css';

const TITLE = 'Vzhled';
const LEAD = 'Logo, barva a fotka prodejny pro web a e-maily. Administrace vypadá pořád stejně.';
const NETWORK = 'Spojení se serverem vypadlo. Vyplněné údaje zůstaly, zkuste to znovu.';

type Form = { brand_accent: string; storefront_alt: string };
const toForm = (v: AppearanceValues): Form => ({ brand_accent: v.brand_accent.toUpperCase(), storefront_alt: v.storefront_alt });

/** NS06–NS08: logo and storefront photo (uploaded right away), brand colour with the contrast check, live preview. */
export function AppearancePage() {
  const settings = useSettingsGroup('appearance');
  const bakery = useSettingsGroup('bakery');
  const name = bakery.data?.values.shop_name;
  useEffect(() => {
    document.title = name ? `Vzhled · ${name}` : 'Vzhled · Nastavení';
  }, [name]);
  if (settings.isPending) return <SettingsSkeleton title={TITLE} lead={LEAD} label="Načítáme vzhled…" cards={[2, 1, 2]} />;
  if (settings.isError) return <LoadError title={TITLE} lead={LEAD} what="Vzhled" retry={() => void settings.refetch()} retrying={settings.isFetching} />;
  return <AppearanceForm key={versionOf(formOnly(settings.data))} saved={settings.data} shopName={name ?? ''} />;
}

// The form restarts when the colour or alt text changes on the server, not when a file upload answers.
const formKeys = new Map<string, object>();
function formOnly(data: GroupResponse<AppearanceValues>): object {
  const key = `${data.values.brand_accent}|${data.values.storefront_alt}`;
  const known = formKeys.get(key);
  if (known) return known;
  const fresh = {};
  formKeys.set(key, fresh);
  return fresh;
}

function AppearanceForm({ saved, shopName }: { saved: GroupResponse<AppearanceValues>; shopName: string }) {
  const initial = toForm(saved.values);
  const [form, setForm] = useState<Form>(initial);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Partial<Record<MediaKey, string>>>({});
  const save = useSaveSettings('appearance');
  const toast = useToast();
  const changes = changedValues(form, initial);
  const dirty = Object.keys(changes).length > 0;

  const own: Record<string, string> = {};
  const colour = colorError(form.brand_accent);
  if (colour) own.brand_accent = colour;
  if (form.storefront_alt.trim().length > ALT_MAX) own.storefront_alt = `Nejvýše ${ALT_MAX} znaků.`;
  const all = { ...own, ...serverErrors };
  const errors = Object.fromEntries(Object.entries(all).filter(([k]) => submitted || touched.has(k) || k in serverErrors));
  const problems = [
    uploadErrors.logo ? 'logo se nenahrálo' : null,
    errors.brand_accent ? (isHex(form.brand_accent) ? 'zvolená barva je moc světlá' : 'barva nemá tvar #RRGGBB') : null,
    uploadErrors.storefront_photo ? 'fotka prodejny se nenahrála' : null,
    errors.storefront_alt ? 'popis fotky je moc dlouhý' : null,
  ].filter((p): p is string => p !== null);
  const summary = joinCs(problems);

  const set = (key: keyof Form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key in serverErrors) setServerErrors((errs) => Object.fromEntries(Object.entries(errs).filter(([k]) => k !== key)));
  };
  const touch = (key: string) => setTouched((t) => new Set(t).add(key));

  const send = () => {
    setFailed(null);
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, initial[k as keyof Form]])) as Partial<Form>;
    save.mutate(changes, {
      onSuccess: (data) => {
        setForm(toForm(data.values));
        setTouched(new Set());
        setSubmitted(false);
        toast.show({ message: 'Vzhled uložen. Web ho ukáže do minuty.', actionLabel: 'Vrátit', onAction: () => save.mutate(before, { onSuccess: (back) => setForm(toForm(back.values)) }) });
      },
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
    if (Object.keys(own).length > 0) {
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
    setUploadErrors({});
  };

  const state = { dirty, saving: save.isPending, failed: Boolean(failed), savedNote: savedLabel(saved.savedAt) };
  const shown = isHex(form.brand_accent) ? form.brand_accent.toUpperCase() : initial.brand_accent;
  const lowContrast = contrastOnWhite(shown) < MIN_CONTRAST;
  const logo = saved.values.logo;

  return (
    <form className={styles.page} onSubmit={submit} noValidate>
      <SettingsHeader title={TITLE} lead={LEAD} state={state} />
      <div className={styles.columns}>
        <div className={styles.column}>
          {problems.length > 0 ? (
            <PageAlert
              title={`Opravte ${problems.length} ${plural(problems.length, 'věc', 'věci', 'věcí')}`}
              action={
                <Button variant="text" onClick={discard}>
                  Vrátit uložené hodnoty
                </Button>
              }
            >
              {summary.charAt(0).toUpperCase() + summary.slice(1)}. Dokud je neopravíte, web používá uložené hodnoty.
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

          <Card className={styles.phoneCard} title={<CardTitle title="Logo" sub="Na webu ve výšce 40 px, v e-mailech jako obrázek PNG." />}>
            <LogoField logo={logo} error={uploadErrors.logo} onError={(msg) => setUploadErrors((u) => ({ ...u, logo: msg }))} />
          </Card>

          <Card className={styles.phoneCard} title={<CardTitle title="Barva značky" />}>
            <div className={styles.swatches} role="group" aria-label="Barva značky">
              {SWATCHES.map((s) => {
                const on = form.brand_accent.toUpperCase() === s.hex;
                return (
                  <button
                    key={s.hex}
                    type="button"
                    className={styles.swatch}
                    style={{ background: s.hex }}
                    aria-pressed={on}
                    aria-label={`${s.name} ${s.hex}`}
                    onClick={() => {
                      set('brand_accent', s.hex);
                      touch('brand_accent');
                    }}
                  >
                    {on ? <Icon name="check" size={20} /> : null}
                  </button>
                );
              })}
              <span className={styles.divider} aria-hidden="true" />
              <span className={styles.previewDot} style={{ background: shown }} data-ring={!SWATCHES.some((s) => s.hex === form.brand_accent.toUpperCase())} aria-hidden="true" />
              <Input
                label="Vlastní barva (#RRGGBB)"
                className={styles.hex}
                value={form.brand_accent}
                maxLength={7}
                spellCheck={false}
                autoCapitalize="characters"
                invalid={Boolean(errors.brand_accent)}
                aria-describedby="brand-accent-note"
                onChange={(e) => set('brand_accent', e.target.value.trim())}
                onBlur={() => {
                  touch('brand_accent');
                  const v = form.brand_accent.trim().toUpperCase();
                  set('brand_accent', /^[0-9A-F]{6}$/.test(v) ? `#${v}` : v);
                }}
              />
            </div>
            {errors.brand_accent ? (
              <p id="brand-accent-note" className={styles.fieldError}>
                <Icon name="error" size={16} />
                {errors.brand_accent}
              </p>
            ) : (
              <p id="brand-accent-note" className="t-small t-muted">
                Barva tlačítek a odkazů na webu a v e-mailech. Administrace zůstává modrá.
                {isHex(form.brand_accent) ? ` Kontrast s bílým textem: ${ratioLabel(contrastOnWhite(form.brand_accent))} : 1 – dobře čitelné.` : ''}
              </p>
            )}
          </Card>

          <Card className={styles.phoneCard} title={<CardTitle title="Fotka prodejny" sub="Na stránce Kontakt a v potvrzení rezervace." />}>
            <StorefrontField
              photo={saved.values.storefront_photo}
              alt={form.storefront_alt}
              altError={errors.storefront_alt}
              onAlt={(v) => set('storefront_alt', v)}
              onAltBlur={() => touch('storefront_alt')}
              error={uploadErrors.storefront_photo}
              onError={(msg) => setUploadErrors((u) => ({ ...u, storefront_photo: msg }))}
            />
          </Card>
        </div>

        <div className={styles.column}>
          <Card className={styles.phoneCard} title={<CardTitle title="Náhled" sub="Takhle uvidí barvu a logo zákazník." />}>
            <div className={styles.mini}>
              <span className={styles.miniLabel}>Web</span>
              <BrandMark logo={logo} name={shopName} />
              <span className={styles.brandButton} style={{ background: shown }}>
                Rezervovat na zítra
              </span>
              <span className={styles.brandLink} style={{ color: shown }}>
                Celá nabídka →
              </span>
            </div>
            <div className={styles.mini}>
              <span className={styles.miniLabel}>E-mail</span>
              <BrandMark logo={logo} name={shopName} />
              <span className="t-body-strong">Rezervace č. 2481 je potvrzená</span>
              <span className={styles.brandButton} style={{ background: shown }}>
                Zobrazit rezervaci
              </span>
            </div>
            {lowContrast ? <PageAlert title="Text na tlačítku je špatně čitelný" live={false} /> : null}
            {dirty ? <p className="t-small t-muted">Web ukazuje uložené hodnoty, dokud změny neuložíte.</p> : null}
          </Card>
        </div>
      </div>
      <MobileSaveBar state={state} />
      <LeaveGuard dirty={dirty && !save.isPending} what="Změny ve vzhledu se ztratí." />
    </form>
  );
}

function BrandMark({ logo, name }: { logo: AppearanceValues['logo']; name: string }) {
  return logo ? <img className={styles.miniLogo} src={logo.url} alt={name ? `Logo ${name}` : 'Logo'} /> : <span className={styles.miniName}>{name || 'Název pekárny'}</span>;
}

/** «Soubor logo.svg obsahuje skript…» (NS07): the server's message gets the chosen file's name. */
const withName = (message: string, file: File) => (message.startsWith('Soubor ') ? `Soubor ${file.name} ${message.slice(7)}` : message);

function useUpload(key: MediaKey, onError: (msg: string | undefined) => void, done: string) {
  const upload = useMediaUpload(key);
  const toast = useToast();
  const send = (file: File | null) => {
    const pre = file ? preUploadError(key, file) : null;
    if (pre) {
      onError(pre);
      return;
    }
    onError(undefined);
    upload.mutate(file, {
      onSuccess: () => toast.show({ message: file ? done : 'Fotka odebrána. Web ji přestane ukazovat do minuty.' }),
      onError: (err) => onError(err instanceof ApiError && err.code === 'validation_failed' ? withName(Object.values(err.fields)[0] ?? err.message, file as File) : err instanceof ApiError && err.status > 0 && err.status < 500 ? err.message : 'Soubor se nepodařilo nahrát. Zkontrolujte připojení a zkuste to znovu.'),
    });
  };
  return { send, pending: upload.isPending };
}

function LogoField({ logo, error, onError }: { logo: AppearanceValues['logo']; error?: string; onError: (msg: string | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { send, pending } = useUpload('logo', onError, 'Logo nahráno. Web ho ukáže do minuty.');
  const pick = () => input.current?.click();
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) send(file);
  };
  const file = (
    <input
      ref={input}
      type="file"
      accept=".svg,.png,image/svg+xml,image/png"
      className="visually-hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) send(f);
      }}
    />
  );
  const hint = 'SVG nebo PNG, nejméně 512 px na šířku, nejvýš 2 MB. Bez loga ukážeme název pekárny písmem.';
  if (logo && !error) {
    const { type, meta } = fileLabel(logo);
    return (
      <>
        <div className={styles.fileRow}>
          <img className={styles.logoPreview} src={logo.url} alt="Nahrané logo" />
          <span className={styles.fileText}>
            <span className="t-body-strong">{`Logo ${type}`}</span>
            <span className="t-small t-muted">{meta}</span>
          </span>
          <Button variant="text" onClick={pick} loading={pending}>
            Vyměnit
          </Button>
          {file}
        </div>
        <p className="t-small t-muted">{hint}</p>
      </>
    );
  }
  return (
    <>
      <div
        className={`${styles.drop} ${error ? styles.dropError : ''}`}
        data-over={over}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <Icon name="upload" className={styles.dropIcon} />
        <span className="t-body t-secondary">Přetáhněte logo sem, nebo</span>
        <Button variant="text" onClick={pick} loading={pending} aria-describedby="logo-note">
          Vybrat soubor
        </Button>
        {file}
      </div>
      {error ? (
        <p id="logo-note" className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : (
        <p id="logo-note" className="t-small t-muted">
          {hint}
        </p>
      )}
    </>
  );
}

type StorefrontProps = { photo: AppearanceValues['storefront_photo']; alt: string; altError?: string; onAlt: (v: string) => void; onAltBlur: () => void; error?: string; onError: (msg: string | undefined) => void };

function StorefrontField({ photo, alt, altError, onAlt, onAltBlur, error, onError }: StorefrontProps) {
  const input = useRef<HTMLInputElement>(null);
  const { send, pending } = useUpload('storefront_photo', onError, 'Fotka prodejny nahrána. Web ji ukáže do minuty.');
  return (
    <div className={styles.photoRow}>
      {photo ? (
        <img className={styles.photo} src={photo.url} alt={alt || 'Fotka prodejny'} width={200} height={150} />
      ) : (
        <span className={styles.photoEmpty}>
          <Icon name="image" />
          <span className="visually-hidden">Fotka zatím není</span>
        </span>
      )}
      <div className={styles.photoFields}>
        <Input label="Popis fotky (pro nevidomé)" helper="Co je na fotce, jednou větou." value={alt} maxLength={ALT_MAX} error={altError} onChange={(e) => onAlt(e.target.value)} onBlur={onAltBlur} />
        <div className={styles.buttons}>
          <Button variant="secondary" onClick={() => input.current?.click()} loading={pending}>
            {photo ? 'Vyměnit fotku' : 'Nahrát fotku'}
          </Button>
          {photo ? (
            <Button variant="text" onClick={() => send(null)} disabled={pending}>
              Odebrat
            </Button>
          ) : null}
          <input
            ref={input}
            type="file"
            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) send(f);
            }}
          />
        </div>
        {error ? (
          <p className={styles.fieldError} role="alert">
            <Icon name="error" size={16} />
            {error}
          </p>
        ) : (
          <p className="t-small t-muted">JPG nebo PNG, nejméně 1200 × 900 px, nejvýš 10 MB. Ořízneme na poměr 4 : 3.</p>
        )}
      </div>
    </div>
  );
}
