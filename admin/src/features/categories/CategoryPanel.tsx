import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { photoProblem } from '../products/ProductPanel';
import { cleanRows, FACTS_MAX, TIPS_MAX, useUpdateCategory, useUploadCategoryPhoto, validateCategory, type WebCategory } from './api';
import styles from './CategoriesPage.module.css';

type Fields = Partial<Record<'name' | 'title' | 'lead' | 'facts' | 'tips' | 'photo' | 'photoAlt', string>>;

function readDims(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('unreadable'));
    img.src = url;
  });
}

/** Edit side panel of one category: Název, Nadpis, Úvodní text, Fakta, Tipy, Fotka (Q8). */
export function CategoryPanel({ category, onClose, onSaved }: { category: WebCategory; onClose: () => void; onSaved: (c: WebCategory) => void }) {
  const [form, setForm] = useState({
    name: category.name,
    title: category.title ?? '',
    lead: category.lead ?? '',
    facts: category.facts.length ? category.facts : [''],
    tips: category.tips.length ? category.tips : [''],
    photoAlt: category.photo?.alt ?? '',
  });
  const [fields, setFields] = useState<Fields>({});
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const update = useUpdateCategory();
  const upload = useUploadCategoryPhoto();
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
    setFields((f) => ({ ...f, [key]: undefined }));
  };

  const pick = async (file: File | undefined) => {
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

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const input = { name: form.name.trim(), title: form.title.trim() || null, lead: form.lead.trim() || null, facts: cleanRows(form.facts), tips: cleanRows(form.tips), photoAlt: form.photoAlt.trim() || null };
    const f: Fields = { ...validateCategory(input), ...(fields.photo ? { photo: fields.photo } : {}) };
    setFields(f);
    if (Object.values(f).some(Boolean)) return;
    setSaving(true);
    try {
      let saved = (await update.mutateAsync({ id: category.id, ...input })).category;
      if (photo) {
        try {
          saved = (await upload.mutateAsync({ id: category.id, file: photo.file })).category;
          setPhoto(null);
        } catch (err) {
          setSaveError(err instanceof ApiError && err.status === 422 ? (Object.values(err.fields)[0] ?? err.message) : 'Texty jsou uložené, ale fotku se nepodařilo nahrát. Zkuste uložit znovu.');
          return;
        }
      }
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'validation_failed') setFields(err.fields as Fields);
      else setSaveError(err instanceof ApiError && err.status === 403 ? 'Texty webu může měnit jen majitel.' : 'Server neodpověděl. Zadané údaje zůstaly, zkuste uložit znovu.');
    } finally {
      setSaving(false);
    }
  };

  const errorCount = Object.values(fields).filter(Boolean).length;
  const current = photo?.url ?? category.photo?.src ?? null;

  return (
    <SidePanel
      open
      onClose={onClose}
      title={`Upravit kategorii ${category.name}`}
      footer={
        <div className={styles.footer}>
          <span className={styles.spacer} />
          {errorCount > 0 ? (
            <span className={styles.footerError} role="status">
              Opravte {errorCount} {errorCount < 5 ? 'pole' : 'polí'}.
            </span>
          ) : null}
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Zrušit
          </Button>
          <Button type="submit" form={formId} icon={saveError ? 'refresh' : 'check'} loading={saving}>
            {saveError ? 'Uložit znovu' : 'Uložit kategorii'}
          </Button>
        </div>
      }
    >
      <form id={formId} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
        {saveError ? <Alert title="Kategorie se neuložila">{saveError}</Alert> : null}

        <div className={styles.field}>
          <span className={styles.label}>Fotka</span>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
          {current ? <img src={current} alt={`Fotka kategorie ${category.name}`} className={styles.preview} /> : null}
          <div className={styles.photoRow}>
            <Button variant="secondary" icon="add_photo_alternate" onClick={() => fileRef.current?.click()}>
              {current ? 'Vyměnit fotku' : 'Vybrat fotku'}
            </Button>
            <span className="t-small t-muted">{photo ? `${photo.file.name} · uloží se s kategorií` : 'JPG nebo PNG, aspoň 1200 × 900 px, do 10 MB.'}</span>
          </div>
          {fields.photo ? (
            <p className={styles.fieldError}>
              <Icon name="error" size={16} />
              {fields.photo}
            </p>
          ) : null}
        </div>

        {current ? (
          <Input
            label="Popis fotky"
            value={form.photoAlt}
            error={fields.photoAlt}
            maxLength={200}
            placeholder="Například Pekař drží bochník chleba"
            helper="Co je na fotce. Přečte ho čtečka pro nevidomé a uvidí vyhledávače."
            onChange={(e) => set('photoAlt', e.target.value)}
          />
        ) : null}
        <Input label="Název" value={form.name} error={fields.name} maxLength={64} helper="V menu webu a ve filtrech Nabídky." onChange={(e) => set('name', e.target.value)} />
        <Input label="Titulek v prohlížeči" value={form.title} error={fields.title} maxLength={120} placeholder={category.name} helper="Název záložky a výsledku ve vyhledávači. Prázdné = název kategorie." onChange={(e) => set('title', e.target.value)} />
        <TextArea label="Úvodní text" value={form.lead} error={fields.lead} max={400} onChange={(v) => set('lead', v)} />

        <hr className={styles.divider} />
        <Rows label="Fakta" hint="Krátké řádky pod úvodem, např. „Kvásek krmíme každý den od roku 1998“." rows={form.facts} max={FACTS_MAX} rowMax={120} error={fields.facts} onChange={(rows) => set('facts', rows)} addLabel="Přidat fakt" />
        <Rows label="Tipy" hint="Rady k uchování a servírování." rows={form.tips} max={TIPS_MAX} rowMax={160} error={fields.tips} onChange={(rows) => set('tips', rows)} addLabel="Přidat tip" />
      </form>
    </SidePanel>
  );
}

function TextArea({ label, value, error, max, onChange }: { label: string; value: string; error?: string; max: number; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <textarea id={id} className={styles.textarea} rows={4} maxLength={max} value={value} aria-invalid={error ? true : undefined} aria-describedby={`${id}-note`} onChange={(e) => onChange(e.target.value)} />
      <p id={`${id}-note`} className={error ? styles.fieldError : styles.note}>
        {error ? <Icon name="error" size={16} /> : null}
        {error ?? `${value.length} / ${max} znaků`}
      </p>
    </div>
  );
}

function Rows({ label, hint, rows, max, rowMax, error, addLabel, onChange }: { label: string; hint: string; rows: string[]; max: number; rowMax: number; error?: string; addLabel: string; onChange: (rows: string[]) => void }) {
  return (
    <fieldset className={styles.rows}>
      <legend className={styles.label}>{label}</legend>
      <p className={styles.note}>{hint}</p>
      {rows.map((row, i) => (
        <div key={i} className={styles.row}>
          <Input label={`${label} ${i + 1}`} value={row} maxLength={rowMax} onChange={(e) => onChange(rows.map((r, j) => (j === i ? e.target.value : r)))} />
          <Button variant="text" icon="delete" aria-label={`Odebrat: ${label} ${i + 1}`} onClick={() => onChange(rows.length === 1 ? [''] : rows.filter((_, j) => j !== i))}>
            <span className="visually-hidden">Odebrat</span>
          </Button>
        </div>
      ))}
      {rows.length < max ? (
        <Button variant="text" icon="add" className={styles.addRow} onClick={() => onChange([...rows, ''])}>
          {addLabel}
        </Button>
      ) : null}
      {error ? (
        <p className={styles.fieldError}>
          <Icon name="error" size={16} />
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
