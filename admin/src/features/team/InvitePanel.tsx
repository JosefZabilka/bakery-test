import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { EMAIL_RE, useMe } from '../../auth/auth';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { Radio } from '../../ui/Radio';
import { useEmailTemplates } from '../emails/api';
import { useInvite, useUpdateUser, type TeamUser } from './api';
import styles from './panels.module.css';

export const INVITABLE_ROLES = [
  { slug: 'vedouci', name: 'Vedoucí prodejny', description: 'Vše kromě uživatelů a stavu systému' },
  { slug: 'prodavac', name: 'Prodavač', description: 'Rezervace, vydávání, zprávy' },
  { slug: 'pekar', name: 'Pekař', description: 'Výroba a velké objednávky' },
];

/** U02 invite panel; with `user` it is «Změnit roli» (e-mail read-only, role preselected). */
export function InvitePanel({ user, onClose, onDone, onEditExisting }: { user: TeamUser | null; onClose: () => void; onDone: (toast: string) => void; onEditExisting: (userId: number) => void }) {
  const me = useMe();
  const canSeeSending = me.data?.permissions.includes('settings.manage') ?? false;
  const templates = useEmailTemplates(canSeeSending);
  const invite = useInvite();
  const update = useUpdateUser();
  const [email, setEmail] = useState(user?.email ?? '');
  const [name, setName] = useState(user?.name ?? '');
  const [role, setRole] = useState(user?.role.slug ?? 'prodavac');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [existingId, setExistingId] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const editing = user !== null;
  const pending = invite.isPending || update.isPending;

  const checkEmail = (value: string) => {
    const problem = EMAIL_RE.test(value.trim()) ? undefined : 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
    setEmailError(problem);
    return problem;
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFailure(null);
    if (editing) {
      update.mutate(
        { id: user.id, role },
        {
          onSuccess: (data) => onDone(`${data.user.name || data.user.email} má roli ${data.user.role.name}.`),
          onError: (err) => setFailure(err instanceof ApiError ? err.message : 'Roli se nepodařilo uložit.'),
        },
      );
      return;
    }
    if (checkEmail(email)) return emailRef.current?.focus();
    setExistingId(null);
    invite.mutate(
      { email: email.trim(), role, ...(name.trim() ? { name: name.trim() } : {}) },
      {
        onSuccess: (data) => onDone(`Pozvánka pro ${data.user.name || data.user.email} je odeslaná.`),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'user_exists') {
            setEmailError(err.fields.email ?? err.message);
            // «Upravit» only for someone else; your own account isn't edited here.
            setExistingId(typeof err.extra.userId === 'number' && err.extra.userId !== me.data?.id ? err.extra.userId : null);
            return emailRef.current?.focus();
          }
          if (err instanceof ApiError && err.fields.email) return setEmailError(err.fields.email);
          setFailure(err instanceof ApiError ? err.message : 'Pozvánku se nepodařilo odeslat.');
        },
      },
    );
  };

  const mode = templates.data?.sending.mode;
  const info =
    mode === 'off'
      ? 'Pozvánka platí 7 dní. Odesílání e-mailů zatím není propojené: e-mail počká ve frontě, dokud se odesílání nenastaví.'
      : mode === 'simulation'
        ? 'Pozvánka platí 7 dní. E-maily se zatím jen zkušebně zachytávají (simulace), adresátovi nepřijdou.'
        : 'Pozvánka platí 7 dní. Odkaz pro nastavení hesla přijde e-mailem.';

  return (
    <SidePanel
      open
      onClose={onClose}
      title={editing ? 'Změnit roli' : 'Pozvat uživatele'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Zrušit
          </Button>
          <Button type="submit" form="invite-form" icon={editing ? 'check' : 'person_add'} loading={pending}>
            {editing ? 'Uložit roli' : 'Poslat pozvánku'}
          </Button>
        </>
      }
    >
      <form id="invite-form" className={styles.form} onSubmit={onSubmit} noValidate>
        {failure ? <Alert title={editing ? 'Roli se nepodařilo uložit' : 'Pozvánku se nepodařilo odeslat'}>{failure}</Alert> : null}
        <div className={styles.field}>
          <Input
            ref={emailRef}
            label="E-mail"
            type="email"
            autoComplete="off"
            value={email}
            readOnly={editing}
            onChange={(e) => {
              setEmail(e.target.value);
              setExistingId(null);
            }}
            onBlur={() => !editing && email.trim() !== '' && checkEmail(email)}
            error={emailError}
          />
          {existingId !== null ? (
            <Button variant="text" icon="edit" className={styles.inlineAction} onClick={() => onEditExisting(existingId)}>
              Upravit tohoto uživatele
            </Button>
          ) : null}
        </div>
        {editing ? null : <Input label="Jméno a příjmení" autoComplete="off" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} helper="Nepovinné, uživatel si ho může upravit." />}
        <fieldset className={styles.roles}>
          <legend className="t-label">Role</legend>
          {INVITABLE_ROLES.map((r) => (
            <Radio
              key={r.slug}
              name="role"
              value={r.slug}
              checked={role === r.slug}
              onChange={() => setRole(r.slug)}
              className={styles.roleOption}
              label={
                <span className={styles.roleText}>
                  <span className="t-body-strong">{r.name}</span>
                  <span className="t-small t-muted">{r.description}</span>
                </span>
              }
            />
          ))}
        </fieldset>
        {editing ? null : (
          <p className={styles.info}>
            <Icon name="info" />
            <span>{info}</span>
          </p>
        )}
      </form>
    </SidePanel>
  );
}
