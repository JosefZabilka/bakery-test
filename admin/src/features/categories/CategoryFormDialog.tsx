import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { useCreateCategory, useRenameCategory, type WebCategory } from './api';
import { checkCategory, cleanName, NAME_MAX, SLUG_MAX, slugify, webPath, type NameCheck } from './model';
import styles from './ProductCategoriesPage.module.css';

type Props = {
  /** null = Nová kategorie (C05), else Upravit kategorii (C12). */
  category: WebCategory | null;
  list: WebCategory[];
  onClose: () => void;
  onSaved: (category: WebCategory, created: boolean) => void;
  /** C08: the name belongs to an archived category, «Obnovit …» restores that one instead. */
  onRestore: (archived: WebCategory) => void;
};

function countLine(n: number): string {
  if (n === 0) return 'Kategorie je zatím prázdná. Na webu se ukáže s prvním produktem.';
  if (n === 1) return 'V kategorii je 1 produkt.';
  if (n <= 4) return `V kategorii jsou ${n} produkty.`;
  return `V kategorii je ${n} produktů.`;
}

/** C05–C12: name + web address. Checked on blur and on save (C06–C08), saving (C09), failed save (C10). */
export function CategoryFormDialog({ category, list, onClose, onSaved, onRestore }: Props) {
  const create = useCreateCategory();
  const rename = useRenameCategory();
  const save = category ? rename : create;
  const [name, setName] = useState(category?.name ?? '');
  const [slug, setSlug] = useState(category?.slug ?? '');
  // A new category's address follows the name until the user edits it.
  const [slugTouched, setSlugTouched] = useState(category !== null);
  const [shown, setShown] = useState<{ name: boolean; slug: boolean }>({ name: false, slug: false });
  const [server, setServer] = useState<NameCheck>({});
  const [failed, setFailed] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // C05: focus on Název when the dialog opens.
  useEffect(() => nameRef.current?.focus(), []);

  const local = checkCategory(list, { name, slug }, category?.id ?? null);
  const errors: NameCheck = { ...local, ...server };
  const nameError = shown.name ? errors.name : undefined;
  const slugError = shown.slug ? errors.slug : undefined;
  const conflict = shown.name ? (errors.conflict ?? local.conflict) : undefined;
  const busy = save.isPending;
  const slugChanged = category !== null && slug.trim() !== category.slug;

  const onName = (value: string) => {
    setName(value);
    setServer({});
    if (!slugTouched) setSlug(slugify(value));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setShown({ name: true, slug: true });
    if (local.name || local.slug) return;
    setFailed(null);
    const input = { name: cleanName(name), slug: slug.trim() };
    const options = {
      onSuccess: (data: { category: WebCategory }) => onSaved(data.category, category === null),
      onError: (err: Error) => {
        if (err instanceof ApiError && err.status === 422 && (err.fields.name || err.fields.slug)) {
          const found = (err.extra.conflict as { id?: number } | undefined)?.id;
          setServer({ name: err.fields.name, slug: err.fields.slug, conflict: list.find((c) => c.id === found) });
          return;
        }
        setFailed(err instanceof ApiError && err.status !== 0 ? err.message : 'Spojení se přerušilo. Změny nejsou uložené, zkuste to znovu.');
      },
    };
    if (category) rename.mutate({ id: category.id, ...input }, options);
    else create.mutate(input, options);
  };

  const blocked = Boolean(shown.name && errors.name) || Boolean(shown.slug && errors.slug);

  return (
    <Dialog
      open
      width={520}
      onClose={() => (busy ? undefined : onClose())}
      title={category ? 'Upravit kategorii' : 'Nová kategorie'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Zrušit
          </Button>
          <Button type="submit" form="category-form" loading={busy} disabled={blocked}>
            {busy ? 'Ukládám…' : failed ? 'Zkusit znovu' : 'Uložit kategorii'}
          </Button>
        </>
      }
    >
      <form id="category-form" className={styles.form} onSubmit={submit} noValidate aria-busy={busy || undefined}>
        {failed ? <Alert title="Kategorii se nepodařilo uložit">{failed}</Alert> : null}
        {category ? (
          <p className={styles.info}>
            <Icon name="info" size={16} />
            <span>{countLine(category.productTotal)}</span>
          </p>
        ) : null}
        <fieldset className={styles.fields} disabled={busy}>
          <Input
            label="Název"
            ref={nameRef}
            value={name}
            maxLength={NAME_MAX + 10}
            placeholder="Například Velikonoční pečivo"
            helper="Zákazníci ho vidí na webu. 2 až 64 znaků."
            error={nameError}
            onChange={(e) => onName(e.target.value)}
            onBlur={() => setShown((s) => ({ ...s, name: true }))}
          />
          {conflict?.archivedAt ? (
            <div>
              <Button variant="secondary" icon="unarchive" onClick={() => onRestore(conflict)}>
                {`Obnovit ${conflict.name}`}
              </Button>
            </div>
          ) : null}
          <Input
            label="Adresa na webu"
            value={slug}
            maxLength={SLUG_MAX}
            helper={
              slugChanged && category
                ? `Pozor: odkazy na ${webPath(category.slug)} přestanou fungovat. Nová adresa: ${webPath(slug.trim() || '…')}`
                : `Stránka kategorie bude na ${webPath(slug.trim() || '…')}. Jen malá písmena bez diakritiky, číslice a pomlčky.`
            }
            error={slugError}
            onChange={(e) => {
              setSlugTouched(true);
              setServer({});
              setSlug(e.target.value.toLowerCase());
            }}
            onBlur={() => setShown((s) => ({ ...s, slug: true }))}
          />
        </fieldset>
      </form>
    </Dialog>
  );
}
