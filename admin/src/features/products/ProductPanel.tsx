import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import type { Category, Product } from '../../api/types';
import { pragueToday, shortDate, WEEKDAY_SHORT_TITLES, WEEKDAY_TITLES } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { Toggle } from '../../ui/Toggle';
import { useCreateProduct, useDayLimit, useUpdateProduct, useUploadPhoto, type ProductInput } from './api';
import styles from './ProductPanel.module.css';

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MIN_W = 1200;
export const MIN_H = 900;

type Fields = Partial<Record<'name' | 'category' | 'priceCzk' | 'dailyLimit' | 'bakingDays' | 'description' | 'weightG' | 'photo', string>>;
type PickedPhoto = { file: File; url: string; width: number; height: number; offset: number };

/** Centred 4:3 crop box in source pixels; `offset` 0–1 moves it along the axis that has room. */
export function cropBox(width: number, height: number, offset = 0.5) {
  if (width / height > 4 / 3) {
    const w = Math.round((height * 4) / 3);
    return { x: Math.round((width - w) * offset), y: 0, width: w, height };
  }
  const h = Math.round((width * 3) / 4);
  return { x: 0, y: Math.round((height - h) * offset), width, height: h };
}

/** Client-side check of the upload rules (the API checks them again). */
export function photoProblem(file: { size: number; type: string }, dims?: { width: number; height: number }): string | null {
  if (!['image/jpeg', 'image/png'].includes(file.type)) return 'Nahrajte fotku ve formátu JPG nebo PNG.';
  if (file.size > MAX_PHOTO_BYTES) return `Fotka má ${Math.ceil(file.size / 1024 / 1024)} MB, může mít nejvýš 10 MB.`;
  if (dims && (dims.width < MIN_W || dims.height < MIN_H)) return `Fotka má ${dims.width} × ${dims.height} px, potřebujeme aspoň 1200 × 900 px.`;
  return null;
}

function readDims(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('unreadable'));
    img.src = url;
  });
}

type Props = {
  product: Product | null;
  categories: Category[];
  onClose: () => void;
  onSaved: (p: Product, created: boolean) => void;
  onDelete: (p: Product) => void;
};

/** E14–E18: add / edit side panel (photo, name, category, price, limit, baking days, Na webu) + one-day limit (E16). */
export function ProductPanel({ product: initial, categories, onClose, onSaved, onDelete }: Props) {
  const [product, setProduct] = useState<Product | null>(initial);
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    category: initial?.category.slug ?? '',
    priceCzk: initial ? String(initial.priceCzk) : '',
    dailyLimit: initial?.dailyLimit === null || initial?.dailyLimit === undefined ? '' : String(initial.dailyLimit),
    bakingDays: initial?.bakingDays ?? [2, 3, 4, 5, 6],
    visibleOnWeb: initial?.visibleOnWeb ?? true,
    description: initial?.description ?? '',
    weightG: initial?.weightG ? String(initial.weightG) : '',
  });
  const [fields, setFields] = useState<Fields>({});
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const upload = useUploadPhoto();
  const dirtyPhotoUrl = photo?.url;

  useEffect(() => () => {
    if (dirtyPhotoUrl) URL.revokeObjectURL(dirtyPhotoUrl);
  }, [dirtyPhotoUrl]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFields((f) => ({ ...f, [key]: undefined }));
  };

  const pick = async (file: File | undefined) => {
    setPhotoError(null);
    setFields((f) => ({ ...f, photo: undefined }));
    if (!file) return;
    const early = photoProblem(file);
    if (early) {
      setFields((f) => ({ ...f, photo: early }));
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const dims = await readDims(url);
      const problem = photoProblem(file, dims);
      if (problem) {
        URL.revokeObjectURL(url);
        setFields((f) => ({ ...f, photo: problem }));
        return;
      }
      setPhoto({ file, url, ...dims, offset: 0.5 });
    } catch {
      URL.revokeObjectURL(url);
      setFields((f) => ({ ...f, photo: 'Fotku se nepodařilo přečíst. Zkuste jiný soubor.' }));
    }
  };

  const validate = (): Fields => {
    const f: Fields = {};
    const name = form.name.trim();
    if (name.length < 2 || name.length > 120) f.name = 'Vyplňte název (2 až 120 znaků).';
    if (!form.category) f.category = 'Vyberte kategorii.';
    if (!/^\d+$/.test(form.priceCzk.trim()) || Number(form.priceCzk) <= 0) f.priceCzk = 'Cena musí být kladné celé číslo v Kč.';
    if (form.dailyLimit.trim() !== '' && !/^\d+$/.test(form.dailyLimit.trim())) f.dailyLimit = 'Denní limit musí být celé číslo, nebo prázdný (bez limitu).';
    if (form.weightG.trim() !== '' && !/^\d+$/.test(form.weightG.trim())) f.weightG = 'Hmotnost zadejte v gramech.';
    if (form.bakingDays.length === 0) f.bakingDays = 'Vyberte aspoň jeden den, kdy produkt pečete.';
    return f;
  };

  const uploadPhoto = async (target: Product): Promise<Product | null> => {
    if (!photo) return target;
    try {
      const res = await upload.mutateAsync({ id: target.id, file: photo.file, crop: cropBox(photo.width, photo.height, photo.offset) });
      setPhoto(null);
      return res.product;
    } catch (e) {
      setPhotoError(e instanceof ApiError && e.status !== 0 && e.status < 500 ? (Object.values(e.fields)[0] ?? e.message) : 'Fotku se nepodařilo nahrát. Produkt je uložený, fotka zůstala původní.');
      return null;
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const f = { ...validate(), ...(fields.photo ? { photo: fields.photo } : {}) };
    setFields(f);
    if (Object.keys(f).some((k) => f[k as keyof Fields])) return;
    const input: ProductInput = {
      name: form.name.trim(),
      category: form.category,
      priceCzk: Number(form.priceCzk),
      dailyLimit: form.dailyLimit.trim() === '' ? null : Number(form.dailyLimit),
      bakingDays: [...form.bakingDays].sort(),
      visibleOnWeb: form.visibleOnWeb,
      description: form.description.trim() || null,
      weightG: form.weightG.trim() === '' ? null : Number(form.weightG),
    };
    setSaving(true);
    const created = product === null;
    try {
      const saved = created ? (await create.mutateAsync(input)).product : (await update.mutateAsync({ id: product.id, ...input })).product;
      setProduct(saved);
      const withPhoto = await uploadPhoto(saved);
      if (withPhoto) onSaved(withPhoto, created);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'validation_failed') {
        setFields(err.fields as Fields);
      } else {
        setSaveError(err instanceof ApiError ? err.message : 'Uložení se nepovedlo.');
      }
    } finally {
      setSaving(false);
    }
  };

  const current = photo?.url ?? product?.photo?.src ?? null;
  const box = photo ? cropBox(photo.width, photo.height, photo.offset) : null;
  const freeAxis = photo ? (photo.width / photo.height > 4 / 3 ? 'x' : photo.width / photo.height < 4 / 3 ? 'y' : null) : null;
  const title = product ? `Upravit: ${product.name}` : 'Nový produkt';
  const formId = useId();

  return (
    <SidePanel
      open
      onClose={onClose}
      title={title}
      footer={
        <div className={styles.footer}>
          {product ? (
            <Button variant="text" icon="delete" className={styles.danger} onClick={() => onDelete(product)}>
              Smazat produkt
            </Button>
          ) : (
            <span />
          )}
          <div className={styles.footerRight}>
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Zrušit
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {saveError ? 'Uložit znovu' : product ? 'Uložit' : 'Přidat produkt'}
            </Button>
          </div>
        </div>
      }
    >
      <form id={formId} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
        {saveError ? (
          <Alert title="Uložení se nepovedlo">
            {saveError} Zadané hodnoty zůstaly, zkuste to znovu.
          </Alert>
        ) : null}
        {Object.values(fields).filter(Boolean).length > 1 ? <Alert title="Zkontrolujte zvýrazněná pole">Produkt zatím není uložený.</Alert> : null}

        <div className={styles.photoBlock}>
          <span className={styles.label}>Fotka</span>
          <div className={`${styles.preview} ${fields.photo ? styles.previewError : ''}`}>
            {current ? (
              <img
                src={current}
                alt={product ? `Fotka: ${product.name}` : 'Vybraná fotka'}
                style={photo && box ? { objectPosition: freeAxis === 'x' ? `${photo.offset * 100}% 50%` : `50% ${photo.offset * 100}%` } : undefined}
              />
            ) : (
              <span className={styles.placeholder}>
                <Icon name="add_photo_alternate" size={24} />
                Zatím bez fotky
              </span>
            )}
          </div>
          {photo && freeAxis ? (
            <label className={styles.offset}>
              <span className="t-small t-secondary">{freeAxis === 'x' ? 'Posunout výřez do stran' : 'Posunout výřez nahoru/dolů'}</span>
              <input type="range" min={0} max={100} value={Math.round(photo.offset * 100)} onChange={(e) => setPhoto({ ...photo, offset: Number(e.target.value) / 100 })} />
            </label>
          ) : null}
          <div className={styles.photoActions}>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
            <Button variant="secondary" icon="add_photo_alternate" onClick={() => fileRef.current?.click()}>
              {current ? 'Vyměnit fotku' : 'Vybrat soubor'}
            </Button>
            {photo ? <span className="t-small t-secondary">{photo.file.name} · uloží se s produktem</span> : null}
          </div>
          {fields.photo ? (
            <p className={styles.error}>
              <Icon name="error" size={16} />
              {fields.photo}
            </p>
          ) : (
            <p className="t-small t-secondary">JPG nebo PNG, aspoň 1200 × 900 px, nejvýš 10 MB. Na webu se ořízne na 4 : 3.</p>
          )}
          {photoError ? (
            <Alert title="Fotku se nepodařilo nahrát">
              {photoError}{' '}
              {product && photo ? (
                <Button
                  variant="text"
                  icon="refresh"
                  loading={upload.isPending}
                  onClick={() =>
                    void uploadPhoto(product).then((p) => {
                      if (p) onSaved(p, false);
                    })
                  }
                >
                  Zkusit znovu
                </Button>
              ) : null}
            </Alert>
          ) : null}
        </div>

        <Input label="Název" value={form.name} error={fields.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />
        <div className={styles.row2}>
          <Select
            label="Kategorie"
            value={form.category}
            error={fields.category}
            onChange={(e) => set('category', e.target.value)}
            options={[{ value: '', label: 'Vyberte' }, ...categories.map((c) => ({ value: c.slug, label: c.name }))]}
          />
          <Input label="Cena za kus" unit="Kč" inputMode="numeric" value={form.priceCzk} error={fields.priceCzk} onChange={(e) => set('priceCzk', e.target.value)} />
        </div>
        <div className={styles.row2}>
          <Input label="Denní limit" unit="ks" inputMode="numeric" value={form.dailyLimit} error={fields.dailyLimit} helper="Prázdné = bez limitu" onChange={(e) => set('dailyLimit', e.target.value)} />
          <Input label="Hmotnost (nepovinné)" unit="g" inputMode="numeric" value={form.weightG} error={fields.weightG} onChange={(e) => set('weightG', e.target.value)} />
        </div>

        <fieldset className={styles.fieldset} aria-describedby={fields.bakingDays ? 'days-error' : undefined}>
          <legend className={styles.label}>Pečeme v tyto dny</legend>
          <div className={styles.days}>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <Checkbox
                key={d}
                label={WEEKDAY_SHORT_TITLES[d]}
                aria-label={WEEKDAY_TITLES[d]}
                checked={form.bakingDays.includes(d)}
                onChange={(e) => set('bakingDays', e.target.checked ? [...form.bakingDays, d] : form.bakingDays.filter((x) => x !== d))}
              />
            ))}
          </div>
          {fields.bakingDays ? (
            <p id="days-error" className={styles.error}>
              <Icon name="error" size={16} />
              {fields.bakingDays}
            </p>
          ) : (
            <p className="t-small t-secondary">Jiné dny si ho zákazníci rezervovat nemůžou. Na jeden den ho otevřete limitem na den níže.</p>
          )}
        </fieldset>

        <div className={styles.toggleRow}>
          <Toggle checked={form.visibleOnWeb} onChange={(v) => set('visibleOnWeb', v)} label="Zobrazit na webu" />
          <span className="t-small t-secondary">{form.visibleOnWeb ? 'Zákazníci ho uvidí v Nabídce.' : 'Skryto: na webu se nenabízí.'}</span>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${formId}-desc`}>
            Popis (nepovinné)
          </label>
          <textarea id={`${formId}-desc`} className={styles.textarea} rows={3} maxLength={500} value={form.description} onChange={(e) => set('description', e.target.value)} />
          {fields.description ? <p className={styles.error}>{fields.description}</p> : null}
        </div>
      </form>

      {product ? <DayLimit product={product} /> : null}
    </SidePanel>
  );
}

/** One-day limit override (E16): never below what's reserved that day; also opens a non-baking day. */
function DayLimit({ product }: { product: Product }) {
  const [date, setDate] = useState(pragueToday());
  const stock = useQuery({
    queryKey: ['products', 'one', product.id, date],
    queryFn: async () => (await api.get<{ product: Product }>(`/admin/products/${product.id}?date=${date}`)).product.stock,
  });
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useDayLimit();
  const s = stock.data;

  const submit = (reset: boolean) => {
    setError(null);
    setDone(null);
    if (!reset && value.trim() !== '' && !/^\d+$/.test(value.trim())) {
      setError('Limit musí být celé číslo, nebo prázdný (bez limitu).');
      return;
    }
    save.mutate(
      { id: product.id, date, ...(reset ? { reset: true } : { limit: value.trim() === '' ? null : Number(value) }) },
      {
        onSuccess: () => {
          setValue('');
          setDone(reset ? `Na ${shortDate(date)} platí zase výchozí limit.` : `Limit na ${shortDate(date)} uložen.`);
          void stock.refetch();
        },
        onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Limit se nepodařilo uložit.'),
      },
    );
  };

  return (
    <section className={styles.dayLimit} aria-labelledby="day-limit-title">
      <h3 id="day-limit-title" className="t-section-title">
        Limit na jeden den
      </h3>
      <p className="t-small t-secondary">Třeba víc vánoček před svátky. Nejde snížit pod už rezervované kusy.</p>
      <div className={styles.row2}>
        <label className={styles.field}>
          <span className={styles.label}>Den</span>
          <input type="date" className={styles.date} min={pragueToday()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <Input label="Limit na tento den" unit="ks" inputMode="numeric" placeholder={s?.limit === null || s?.limit === undefined ? 'bez limitu' : String(s.limit)} value={value} error={error ?? undefined} onChange={(e) => setValue(e.target.value)} />
      </div>
      {stock.isError ? <p className={styles.error}>Stav dne se nepodařilo načíst.</p> : null}
      {s ? (
        <p className="t-small" role="status">
          {s.override ? 'Platí limit na den' : s.baked ? 'Platí výchozí limit' : 'Tento den se nepeče'}
          {s.baked ? ` · ${s.limit === null ? 'bez limitu' : `${s.limit} ks`} · rezervováno ${s.reserved} ks${s.remaining !== null ? ` · zbývá ${s.remaining} ks` : ''}` : ''}
        </p>
      ) : null}
      {done ? <p className={styles.ok}>{done}</p> : null}
      <div className={styles.dayActions}>
        <Button variant="secondary" onClick={() => submit(false)} loading={save.isPending && !save.variables?.reset}>
          Uložit limit na den
        </Button>
        {s?.override ? (
          <Button variant="text" onClick={() => submit(true)} loading={save.isPending && save.variables?.reset === true}>
            Vrátit na výchozí
          </Button>
        ) : null}
      </div>
    </section>
  );
}
