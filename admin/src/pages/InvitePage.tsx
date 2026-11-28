import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api/client';
import { meKey, passwordProblem, type StaffUser } from '../auth/auth';
import { moment } from '../lib/format';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { SkeletonRows } from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { AuthCard } from './AuthCard';
import styles from './AuthCard.module.css';

let inviteToken = '';

/** Token from the invitation link (/admin/pozvanka#token=…), removed from the address bar like the reset link. */
function takeInviteToken(): string {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (fromHash) {
    inviteToken = fromHash;
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }
  return inviteToken;
}

type Invitation = { email: string; name: string; role: string; expiresAt: string | null };

/** Staff accept-invite page (not designed, Q14: A01 layout): set name + password, then signed in. */
export function InvitePage() {
  const [token] = useState(takeInviteToken);
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const invitation = useQuery({
    queryKey: ['invitation', token],
    enabled: token !== '',
    retry: false,
    queryFn: async () => (await api.get<{ invitation: Invitation }>(`/admin/invitations/${encodeURIComponent(token)}`)).invitation,
  });
  const accept = useMutation({
    mutationFn: (input: { name: string; password: string }) => api.post<{ user: StaffUser }>(`/admin/invitations/${encodeURIComponent(token)}/accept`, input),
    onSuccess: (data) => qc.setQueryData(meKey, data.user),
  });
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; password?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const invalid = token === '' || (invitation.error instanceof ApiError && invitation.error.status === 410) || (accept.error instanceof ApiError && accept.error.status === 410);
  if (invalid) {
    return (
      <AuthCard title="Pozvánka už neplatí">
        <p className="t-body t-secondary">Odkaz z pozvánky platí 7 dní a dá se použít jen jednou. Požádejte majitele pekárny, ať vám pošle novou pozvánku.</p>
        <Button variant="secondary" fullWidth onClick={() => navigate('/prihlaseni')}>
          Přejít na přihlášení
        </Button>
      </AuthCard>
    );
  }
  if (invitation.isPending) {
    return (
      <AuthCard title="Přijetí pozvánky">
        <SkeletonRows rows={3} label="Načítáme pozvánku…" />
      </AuthCard>
    );
  }
  if (invitation.isError) {
    return (
      <AuthCard title="Přijetí pozvánky">
        <Alert title="Pozvánku se nepodařilo načíst">{invitation.error.message}</Alert>
        <Button variant="secondary" icon="refresh" fullWidth onClick={() => void invitation.refetch()}>
          Zkusit znovu
        </Button>
      </AuthCard>
    );
  }

  const inv = invitation.data;
  const nameValue = name ?? inv.name;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFailure(null);
    const next = { name: nameValue.trim() ? undefined : 'Vyplňte své jméno.', password: passwordProblem(password) ?? undefined };
    setErrors(next);
    if (next.name) return nameRef.current?.focus();
    if (next.password) return passwordRef.current?.focus();
    accept.mutate(
      { name: nameValue.trim(), password },
      {
        onSuccess: () => {
          toast.show({ message: 'Vítejte v administraci. Účet je připravený.' });
          navigate('/', { replace: true });
        },
        onError: (err) => {
          if (err instanceof ApiError && (err.fields.name || err.fields.password)) return setErrors({ name: err.fields.name, password: err.fields.password });
          if (!(err instanceof ApiError && err.status === 410)) setFailure(err instanceof ApiError ? err.message : 'Zkuste to prosím znovu.');
        },
      },
    );
  };

  return (
    <AuthCard title="Přijetí pozvánky">
      {failure ? <Alert title="Účet se nepodařilo založit">{failure}</Alert> : null}
      <p className="t-body t-secondary">
        Pekárna vás zve do administrace jako <strong>{inv.role}</strong>. Přihlašovat se budete e-mailem {inv.email}.{inv.expiresAt ? ` Pozvánka platí do ${moment(inv.expiresAt)}.` : ''}
      </p>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <Input ref={nameRef} label="Jméno a příjmení" autoComplete="name" value={nameValue} onChange={(e) => setName(e.target.value)} error={errors.name} maxLength={120} />
        <Input
          ref={passwordRef}
          label="Heslo"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          helper="Aspoň 8 znaků, písmeno a číslice."
          error={errors.password}
        />
        <Button type="submit" fullWidth loading={accept.isPending}>
          Založit účet a přihlásit se
        </Button>
      </form>
    </AuthCard>
  );
}
