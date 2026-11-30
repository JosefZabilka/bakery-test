import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import type { Category, Product } from '../../api/types';
import { pragueToday, shortDate, WEEKDAY_SHORT_TITLES, WEEKDAY_TITLES } from '../../lib/format';
import { bakingSentence } from '../../lib/shop';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { Toggle } from '../../ui/Toggle';
import { useCreateProduct, useDayLimit, useUpdateProduct, useUploadPhoto, type ProductInput } from './api';
import styles from './ProductPanel.module.css';

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MIN_W = 1200;
export const MIN_H = 900;
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

type Fields = Partial<Record<'name' | 'category' | 'priceCzk' | 'dailyLimit' | 'bakingDays' | 'photo' | 'photoAlt', string>>;
type PickedPhoto = { file: File; url: string };

/** Client-side check of the upload rules (E15; the API checks them again). */
export function photoProblem(file: { size: number; type: string }, dims?: { width: number; height: number }): string | null {
  if (!['image/jpeg', 'image/png'].includes(file.type)) return 'Nahrajte fotku ve formátu JPG nebo PNG.';
  if (file.size > MAX_PHOTO_BYTES) return `Fotka má ${Math.ceil(file.size / 1024 / 1024)} MB. Nahrajte menší než 10 MB.`;
  if (dims && (dims.width < MIN_W || dims.height < MIN_H)) return `Fotka má ${dims.width} × ${dims.height} px. Nahrajte aspoň 1200 × 900 px.`;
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
  /** Opening weekdays (F01); «Pečeme každý den, kdy je otevřeno» = all of them. */
  openDays: number[] | null;
  onClose: () => void;
  onSaved: (p: Product, created: boolean) => void;
  onDelete: (p: Product) => void;
};

/** E14–E18: add / edit side panel (photo, name, category, price, limit, Dostupnost) + one-day limit (no frame). */
export function ProductPanel({ product: initial, categories, openDays, onClose, onSaved, onDelete }: Props) {
  const open = openDays && openDays.length > 0 ? openDays : [1, 2, 3, 4, 5, 6];
  const [product, setProduct] = useState<Product | null>(initial);
  const everyDay = (days: number[]) => open.every((d) => days.includes(d));
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    category: initial?.category.slug ?? '',
    priceCzk: initial ? String(initial.priceCzk) : '',
    dailyLimit: initial?.dailyLimit === null || initial?.dailyLimit === undefined ? '' : String(initial.dailyLimit),
    allDays: initial ? everyDay(initial.bakingDays) : true,
    bakingDays: initial?.bakingDays ?? open,
    visibleOnWeb: initial?.visibleOnWeb ?? true,
    photoAlt: initial?.photo?.alt ?? '',
  });
  const [fields, setFields] = useState<Fields>({});
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const upload = useUploadPhoto();
  const formId = useId();
  const pickedUrl = photo?.url;

  useEffect(
    () => () => {
      if (pickedUrl) URL.revokeObjectURL(pickedUrl);
    },
    [pickedUrl],
  );

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFields((f) => ({ ...f, [key === 'allDays' ? 'bakingDays' : key]: undefined }));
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
      const problem = photoProblem(file, await readDims(url));
      if (problem) {
        URL.revokeObjectURL(url);
        setFields((f) => ({ ...f, photo: problem }));
        return;
      }
      setPhoto({ file, url });
    } catch {
      URL.revokeObjectURL(url);
      setFields((f) => ({ ...f, photo: 'Fotku se nepodařilo přečíst. Zkuste jiný soubor.' }));
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void pick(e.dataTransfer.files[0]);
  };

  const days = form.allDays ? open : form.bakingDays;
  const validate = (): Fields => {
    const f: Fields = {};
    const name = form.name.trim();
    if (name.length === 0) f.name = 'Zadejte název produktu.';
    else if (name.length < 2 || name.length > 120) f.name = 'Název má mít 2 až 120 znaků.';
    if (!form.category) f.category = 'Vyberte kategorii – podle ní se produkt ukáže v Co pečeme.';
    if (!/^\d+$/.test(form.priceCzk.trim()) || Number(form.priceCzk) <= 0) f.priceCzk = 'Cena musí být větší než 0 Kč.';
    if (form.dailyLimit.trim() !== '' && !/^\d+$/.test(form.dailyLimit.trim())) f.dailyLimit = 'Zadejte celé číslo, nebo nechte prázdné.';
    if (days.length === 0) f.bakingDays = 'Vyberte aspoň jeden den, kdy produkt pečete.';
    return f;
  };

  const uploadPhoto = async (target: Product): Promise<Product | null> => {
    if (!photo) return target;
    try {
      const res = await upload.mutateAsync({ id: target.id, file: photo.file });
      setPhoto(null);
      return res.product;
    } catch (e) {
      setPhotoError(e instanceof ApiError && e.status === 422 ? (Object.values(e.fields)[0] ?? e.message) : 'Spojení se přerušilo. Původní fotka zůstává.');
      return null;
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError(false);
    const f = { ...validate(), ...(fields.photo ? { photo: fields.photo } : {}) };
    setFields(f);
    if (Object.values(f).some(Boolean)) return;
    const input: ProductInput = {
      name: form.name.trim(),
      category: form.category,
      priceCzk: Number(form.priceCzk),
      dailyLimit: form.dailyLimit.trim() === '' ? null : Number(form.dailyLimit),
      bakingDays: [...days].sort((a, b) => a - b),
      visibleOnWeb: form.visibleOnWeb,
      // The description belongs to a photo: sent only when there is one (picked or saved).
      ...(photo || product?.photo ? { photoAlt: form.photoAlt.trim() === '' ? null : form.photoAlt.trim() } : {}),
    };
    setSaving(true);
    const created = product === null;
    try {
      const saved = created ? (await create.mutateAsync(input)).product : (await update.mutateAsync({ id: product.id, ...input })).product;
      setProduct(saved);
      const withPhoto = await uploadPhoto(saved);
      if (withPhoto) onSaved(withPhoto, created);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'validation_failed') setFields(err.fields as Fields);
      else setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const errorCount = Object.values(fields).filter(Boolean).length;
  const current = photo?.url ?? product?.photo?.src ?? null;
  const categoryName = categories.find((c) => c.slug === form.category)?.name;

  return (
    <SidePanel
      open
      onClose={onClose}
      title={product ? 'Upravit produkt' : 'Nový produkt'}
      footer={
        <div className={styles.footer}>
          {product && !saveError ? (
            <Button variant="secondary" icon="delete" onClick={() => onDelete(product)}>
              Smazat produkt
            </Button>
          ) : null}
          <span className={styles.spacer} />
          {errorCount > 0 ? (
            <span className={styles.footerError} role="status">
              Opravte {errorCount} {errorCount === 1 ? 'pole' : errorCount < 5 ? 'pole' : 'polí'}.
            </span>
          ) : null}
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Zrušit
          </Button>
          <Button type="submit" form={formId} icon={saveError ? 'refresh' : 'check'} loading={saving}>
            {saveError ? 'Uložit znovu' : product ? 'Uložit produkt' : 'Přidat produkt'}
          </Button>
        </div>
      }
    >
      <form id={formId} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
        {saveError ? <Alert title="Produkt se neuložil">Server neodpověděl. Zadané údaje zůstaly, zkuste uložit znovu.</Alert> : null}

        <div className={styles.photoBlock}>
          <span className={styles.label} id={`${formId}-photo`}>
            Fotka
          </span>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
          {current ? (
            <>
              <img src={current} alt={product ? `Fotka: ${product.name}` : 'Vybraná fotka'} className={styles.preview} />
              {photoError ? (
                <div className={styles.photoAlert}>
                  <Alert title="Fotku se nepodařilo nahrát">{photoError}</Alert>
                  {product && photo ? (
                    <Button
                      variant="secondary"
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
                </div>
              ) : (
                <div className={styles.photoRow}>
                  <Button variant="secondary" icon="add_photo_alternate" onClick={() => fileRef.current?.click()}>
                    Vyměnit fotku
                  </Button>
                  <span className="t-small t-muted">{photo ? `${photo.file.name} · uloží se s produktem` : 'Na webu se ořízne na 4 : 3, důležité ať je uprostřed.'}</span>
                </div>
              )}
            </>
          ) : (
            <div
              className={`${styles.drop} ${dragging ? styles.dragging : ''} ${fields.photo ? styles.dropError : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <Icon name="add_photo_alternate" size={24} />
              <span className={styles.dropRow}>
                Přetáhněte fotku sem, nebo
                <Button variant="text" aria-describedby={`${formId}-photo`} onClick={() => fileRef.current?.click()}>
                  Vybrat soubor
                </Button>
              </span>
              <span className="t-small t-muted">JPG nebo PNG, aspoň 1200 × 900 px, do 10 MB</span>
            </div>
          )}
          {fields.photo ? (
            <p className={styles.error}>
              <Icon name="error" size={16} />
              {fields.photo}
            </p>
          ) : null}
        </div>

        {current ? (
          <Input
            label="Popis fotky"
            placeholder="Například Kváskový chléb nakrojený na prkénku"
            value={form.photoAlt}
            error={fields.photoAlt}
            maxLength={200}
            helper="Co je na fotce. Přečte ho čtečka pro nevidomé a uvidí vyhledávače."
            onChange={(e) => set('photoAlt', e.target.value)}
          />
        ) : null}
        <Input label="Název" placeholder="Například Chléb kváskový 1 kg" value={form.name} error={fields.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />
        <Select
          label="Kategorie"
          value={form.category}
          error={fields.category}
          helper={categories.find((c) => c.slug === form.category)?.archived ? 'Kategorie je v archivu: produkt na webu není vidět.' : 'Určuje sekci v Co pečeme a filtr v Nabídce na webu.'}
          onChange={(e) => set('category', e.target.value)}
          // Archived categories only for a product already in one (T-1193); new ones go to active categories.
          options={[
            { value: '', label: 'Vyberte kategorii', disabled: true },
            ...categories.filter((c) => !c.archived || c.slug === initial?.category.slug).map((c) => ({ value: c.slug, label: c.archived ? `${c.name} (v archivu)` : c.name })),
          ]}
        />
        <div className={styles.row2}>
          <Input label="Cena za kus" unit="Kč" inputMode="numeric" value={form.priceCzk} error={fields.priceCzk} onChange={(e) => set('priceCzk', e.target.value)} />
          <Input label="Denní limit" unit="ks" inputMode="numeric" value={form.dailyLimit} error={fields.dailyLimit} helper="Prázdné = bez limitu." onChange={(e) => set('dailyLimit', e.target.value)} />
        </div>
        {product ? <DayLimit product={product} /> : null}

        <hr className={styles.divider} />
        <span className="t-body-strong">Dostupnost</span>
        <div className={styles.toggleRow}>
          <Toggle checked={form.visibleOnWeb} onChange={(v) => set('visibleOnWeb', v)} label="Zobrazit na webu" hideLabel />
          <span className={styles.toggleText}>
            <span className="t-body-strong">Zobrazit na webu</span>
            <span className="t-small t-muted">{`Zákazníci ho uvidí v Nabídce a v Co pečeme${product && categoryName ? ` › ${categoryName}` : ''} a můžou ho rezervovat.`}</span>
          </span>
        </div>
        <fieldset className={styles.fieldset} aria-describedby={fields.bakingDays ? `${formId}-days-error` : undefined}>
          <legend className="visually-hidden">Kdy pečeme</legend>
          <Radio name={`${formId}-days`} label="Pečeme každý den, kdy je otevřeno" checked={form.allDays} onChange={() => set('allDays', true)} />
          <Radio name={`${formId}-days`} label="Jen ve vybrané dny" checked={!form.allDays} onChange={() => set('allDays', false)} />
          {!form.allDays ? (
            <>
              <div className={styles.days}>
                {ALL_DAYS.filter((d) => open.includes(d) || form.bakingDays.includes(d)).map((d) => (
                  <Checkbox
                    key={d}
                    label={WEEKDAY_SHORT_TITLES[d]}
                    aria-label={WEEKDAY_TITLES[d]}
                    checked={form.bakingDays.includes(d)}
                    onChange={(e) => set('bakingDays', e.target.checked ? [...form.bakingDays, d] : form.bakingDays.filter((x) => x !== d))}
                  />
                ))}
              </div>
              {form.bakingDays.length > 0 && !fields.bakingDays ? <p className={`t-small t-muted ${styles.indent}`}>Na webu se ukáže „{bakingSentence(form.bakingDays)}“, jiné dny nejde rezervovat.</p> : null}
            </>
          ) : null}
          {fields.bakingDays ? (
            <p id={`${formId}-days-error`} className={`${styles.error} ${styles.indent}`}>
              <Icon name="error" size={16} />
              {fields.bakingDays}
            </p>
          ) : null}
        </fieldset>
      </form>
    </SidePanel>
  );
}

/** One-day limit override (no frame; Bragi's suggestion): never below what's reserved, also opens a non-baking day. */
function DayLimit({ product }: { product: Product }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(pragueToday());
  const stock = useQuery({
    queryKey: ['products', 'one', product.id, date],
    queryFn: async () => (await api.get<{ product: Product }>(`/admin/products/${product.id}?date=${date}`)).product.stock,
    enabled: open,
  });
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useDayLimit();
  const s = stock.data;

  if (!open) {
    return (
      <Button variant="text" className={styles.linkButton} onClick={() => setOpen(true)}>
        Změnit limit jen pro jeden den
      </Button>
    );
  }

  const submit = (reset: boolean) => {
    setError(null);
    setDone(null);
    if (!reset && value.trim() !== '' && !/^\d+$/.test(value.trim())) {
      setError('Zadejte celé číslo, nebo nechte prázdné (bez limitu).');
      return;
    }
    save.mutate(
      { id: product.id, date, ...(reset ? { reset: true } : { limit: value.trim() === '' ? null : Number(value) }) },
      {
        onSuccess: () => {
          setValue('');
          setDone(reset ? `${shortDate(date)}: zase platí výchozí limit.` : `${shortDate(date)}: limit uložen.`);
          void stock.refetch();
        },
        onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Limit se nepodařilo uložit.'),
      },
    );
  };

  return (
    <section className={styles.dayLimit} aria-label="Limit jen pro jeden den">
      <div className={styles.dayRow}>
        <label className={styles.field}>
          <span className={styles.label}>Den</span>
          <input type="date" className={styles.date} min={pragueToday()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <Input label="Limit na tento den" unit="ks" inputMode="numeric" placeholder={s?.limit === null || s?.limit === undefined ? 'bez limitu' : String(s.limit)} value={value} error={error ?? undefined} onChange={(e) => setValue(e.target.value)} />
        <Button variant="text" icon="close" aria-label="Zavřít limit na jeden den" className={styles.closeDay} onClick={() => setOpen(false)}>
          <span className="visually-hidden">Zavřít</span>
        </Button>
      </div>
      {stock.isError ? <p className={styles.error}>Stav dne se nepodařilo načíst.</p> : null}
      {s ? (
        <p className="t-small t-secondary" role="status">
          {shortDate(date)}: {s.override ? 'limit jen pro tento den' : s.baked ? 'výchozí limit' : 'tento den se nepeče'}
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
