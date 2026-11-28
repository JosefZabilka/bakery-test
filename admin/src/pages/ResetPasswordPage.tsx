import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { EMAIL_RE, passwordProblem, useForgotPassword, useResetPassword } from '../auth/auth';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { useToast } from '../ui/Toast';
import { AuthCard } from './AuthCard';
import styles from './AuthCard.module.css';

let linkToken = '';

/**
 * Token from the e-mail link (/admin/nove-heslo#token=…). The fragment never reaches server
 * logs; it is removed from the address bar and kept here (idempotent for StrictMode re-runs).
 */
export function takeToken(): string {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (fromHash) {
    linkToken = fromHash;
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }
  return linkToken;
}

/** Admin reset page (not designed; T-957 fallback from WA-D13/D14/D15 in admin components). */
export function ResetPasswordPage() {
  const [token] = useState(takeToken);
  const navigate = useNavigate();
  const toast = useToast();
  const reset = useResetPassword();
  const forgot = useForgotPassword();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [expired, setExpired] = useState(token === '');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const passwordRef = useRef<HTMLInputElement>(null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFailure(null);
    const problem = passwordProblem(password);
    setError(problem ?? undefined);
    if (problem) return passwordRef.current?.focus();
    reset.mutate(
      { token, password },
      {
        onSuccess: () => {
          toast.show({ message: 'Heslo je změněné' });
          navigate('/', { replace: true });
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'reset_link_invalid') return setExpired(true);
          if (err instanceof ApiError && err.fields.password) return setError(err.fields.password);
          setFailure(err instanceof ApiError ? err.message : 'Zkuste to prosím znovu.');
        },
      },
    );
  };

  const onResend = (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!EMAIL_RE.test(value)) return setEmailError('Zadejte e-mail, na který vám pošleme odkaz.');
    setEmailError(undefined);
    forgot.mutate(value, {
      onSuccess: () => navigate('/zapomenute-heslo', { state: { email: value } }),
      onError: (err) => setFailure(err instanceof ApiError ? err.message : 'Zkuste to prosím znovu.'),
    });
  };

  if (expired) {
    return (
      <AuthCard title="Odkaz už neplatí">
        {failure ? <Alert title="Odkaz se nepodařilo poslat">{failure}</Alert> : null}
        <p className="t-body t-secondary">Odkaz na nové heslo platí 30 minut a dá se použít jen jednou. Pošlete si nový, přijde do pár vteřin.</p>
        <form className={styles.form} onSubmit={onResend} noValidate>
          <Input label="E-mail" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} error={emailError} />
          <Button type="submit" fullWidth loading={forgot.isPending}>
            Poslat nový odkaz
          </Button>
        </form>
        <div className={styles.footerRow}>
          <span />
          <Button variant="text" onClick={() => navigate('/prihlaseni')}>
            Zpět na přihlášení
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Nastavte si nové heslo">
      {failure ? <Alert title="Heslo se nepodařilo uložit">{failure}</Alert> : null}
      <p className="t-body t-secondary">Po uložení vás přihlásíme a na ostatních zařízeních odhlásíme.</p>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <Input
          ref={passwordRef}
          label="Nové heslo"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          helper="Aspoň 8 znaků, písmeno a číslice."
          error={error}
        />
        <Button type="submit" fullWidth loading={reset.isPending}>
          Uložit nové heslo
        </Button>
      </form>
    </AuthCard>
  );
}
