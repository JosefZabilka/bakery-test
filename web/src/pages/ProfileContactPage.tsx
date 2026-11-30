import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { ME_KEY, updateMe, useMe, type ProfilePatch } from '../account/api';
import { formatPhone } from '../account/orderStatus';
import { loginPath } from '../account/returnTo';
import { ApiError } from '../api/client';
import { useSettings } from '../api/queries';
import type { Customer } from '../api/types';
import { ProfileMenu } from '../components/ProfileMenu';
import { usePageMeta } from '../lib/usePageMeta';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { Toast } from '../ui/Toast';
import styles from './ProfilePage.module.css';

/** Profil – Kontakt a adresa (/ucet/kontakt): name, phone, e-mail, delivery address and password; signed out → login and back. */
export function ProfileContactPage() {
  usePageMeta('Kontakt a adresa', { noindex: true });
  const me = useMe();
  if (me.isPending) return <ContactSkeleton />;
  if (me.isError) {
    return (
      <div className={styles.page}>
        <div className={styles.main}>
          <Alert type="error" title="Profil se nepodařilo načíst">
            Zkontrolujte připojení a zkuste to znovu.
          </Alert>
          <Button variant="secondary" icon="refresh" loading={me.isFetching} onClick={() => void me.refetch()}>
            Zkusit znovu
          </Button>
        </div>
      </div>
    );
  }
  if (!me.data) return <Navigate to={loginPath('/ucet/kontakt')} replace />;
  return <Contact customer={me.data} />;
}

function Contact({ customer }: { customer: Customer }) {
  const [toast, setToast] = useState<string | null>(null);
  return (
    <div className={styles.page}>
      <ProfileMenu />
      <div className={styles.main}>
        <Link to="/ucet" className={styles.link}>
          <Icon name="arrow_back" size={20} /> Moje objednávky
        </Link>
        <ContactSection customer={customer} onSaved={() => setToast('Uloženo')} />
      </div>
      {toast ? (
        <div className={styles.toastArea}>
          <Toast message={toast} onClose={() => setToast(null)} />
        </div>
      ) : null}
    </div>
  );
}

type Field = 'name' | 'phone' | 'address';

function ContactSection({ customer, onSaved }: { customer: Customer; onSaved: () => void }) {
  const [open, setOpen] = useState<Field | null>(null);
  const a = customer.address;
  // «Adresa pro doručení» only while the bakery delivers (or the customer already has one saved).
  const delivery = Boolean(useSettings().data?.delivery?.enabled) || a !== null;
  return (
    <section className={styles.section} aria-labelledby="kontakt-h">
      <h1 id="kontakt-h" className={styles.h1}>
        Kontakt a adresa
      </h1>
      <ul className={styles.rows}>
        <EditableRow field="name" label="Jméno" value={customer.name} customer={customer} open={open} setOpen={setOpen} onSaved={onSaved} />
        <EditableRow field="phone" label="Telefon" value={customer.phone ? formatPhone(customer.phone) : null} customer={customer} open={open} setOpen={setOpen} onSaved={onSaved} />
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.small}>E-mail</span>
            <span className={styles.body}>{customer.email}</span>
          </span>
        </li>
        {delivery ? (
          <EditableRow
            field="address"
            label="Adresa pro doručení"
            value={a ? [a.street, a.city, a.note].filter(Boolean).join(', ') : null}
            customer={customer}
            open={open}
            setOpen={setOpen}
            onSaved={onSaved}
          />
        ) : null}
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.small}>Heslo</span>
            <span className={styles.body}>••••••••</span>
          </span>
          <Link to="/zapomenute-heslo" state={{ email: customer.email }} className={styles.editBtn} aria-label="Změnit heslo">
            <Icon name="edit" size={20} />
          </Link>
        </li>
      </ul>
    </section>
  );
}

type RowProps = { field: Field; label: string; value: string | null; customer: Customer; open: Field | null; setOpen: (f: Field | null) => void; onSaved: () => void };

/** Inline edit (Bragi's proposal): the row turns into its Input + «Uložit» / «Zrušit». */
function EditableRow({ field, label, value, customer, open, setOpen, onSaved }: RowProps) {
  const queryClient = useQueryClient();
  const editing = open === field;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  const begin = () => {
    const a = customer.address;
    setDraft(field === 'name' ? { name: customer.name } : field === 'phone' ? { phone: customer.phone ? formatPhone(customer.phone) : '' } : { street: a?.street ?? '', city: a?.city ?? '', postcode: a?.postcode ?? '', note: a?.note ?? '' });
    setErrors({});
    setProblem(null);
    setOpen(field);
  };
  const close = () => {
    setOpen(null);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const body: ProfilePatch =
      field === 'name'
        ? { name: draft.name?.trim() ?? '' }
        : field === 'phone'
          ? { phone: draft.phone?.trim() ? draft.phone.trim() : null }
          : { address: draft.street?.trim() || draft.city?.trim() || draft.postcode?.trim() ? { street: draft.street?.trim() ?? '', city: draft.city?.trim() ?? '', postcode: draft.postcode?.trim() ?? '', note: draft.note?.trim() || null } : null };
    setSaving(true);
    setProblem(null);
    try {
      const { customer: next } = await updateMe(body);
      queryClient.setQueryData(ME_KEY, next);
      close();
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        setErrors(Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k.replace('address.', ''), v])));
      } else {
        setProblem(err instanceof ApiError && err.status > 0 && err.status < 500 ? err.message : 'Uložit se nepodařilo. Zkuste to prosím znovu.');
      }
    } finally {
      setSaving(false);
    }
  };
  const input = (key: string, inputLabel: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Input
      label={inputLabel}
      value={draft[key] ?? ''}
      error={errors[key]}
      readOnly={saving}
      onChange={(e) => {
        setDraft({ ...draft, [key]: e.target.value });
        if (errors[key]) setErrors({ ...errors, [key]: '' });
      }}
      {...extra}
    />
  );

  if (editing) {
    return (
      <li className={styles.rowEdit}>
        <form onSubmit={(e) => void save(e)} noValidate className={styles.editForm}>
          {field === 'name' ? input('name', label, { autoComplete: 'name', autoFocus: true }) : null}
          {field === 'phone' ? input('phone', label, { type: 'tel', inputMode: 'tel', autoComplete: 'tel', placeholder: 'např. 777 123 456', autoFocus: true }) : null}
          {field === 'address' ? (
            <>
              {input('street', 'Ulice a číslo', { autoComplete: 'street-address', autoFocus: true })}
              {input('city', 'Město', { autoComplete: 'address-level2' })}
              {input('postcode', 'PSČ', { autoComplete: 'postal-code', inputMode: 'numeric' })}
              {input('note', 'Poznámka pro řidiče (nepovinné)')}
            </>
          ) : null}
          {problem ? <Alert type="error" title={problem} /> : null}
          <div className={styles.actions}>
            <Button type="submit" size="M" loading={saving}>
              Uložit
            </Button>
            <Button variant="ghost" size="M" disabled={saving} onClick={close}>
              Zrušit
            </Button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li className={styles.row}>
      <span className={styles.rowText}>
        <span className={styles.small}>{label}</span>
        <span className={value ? styles.body : `${styles.body} ${styles.muted}`}>{value ?? 'Nevyplněno'}</span>
      </span>
      <button ref={editButton} type="button" className={styles.editBtn} aria-label={`Upravit ${label.toLowerCase()}`} onClick={begin}>
        <Icon name="edit" size={20} />
      </button>
    </li>
  );
}

function ContactSkeleton() {
  return (
    <div className={styles.page} aria-busy="true" aria-label="Načítáme kontakt">
      <div className={styles.main}>
        <span className={styles.skelTitle} />
        <span className={styles.skelLine} />
        <span className={styles.skelLine} />
        <span className={styles.skelLine} />
      </div>
    </div>
  );
}
