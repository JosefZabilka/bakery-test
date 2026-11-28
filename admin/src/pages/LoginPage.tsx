import { useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { EMAIL_RE, useForgotPassword, useLogin } from '../auth/auth';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Input } from '../ui/Input';
import { AuthCard } from './AuthCard';
import styles from './AuthCard.module.css';

/** The workshop app (phase 5c) on the same host; a dev setup on another port sets VITE_WORKSHOP_URL. */
const WORKSHOP_URL = (import.meta.env.VITE_WORKSHOP_URL as string | undefined) ?? '/dilna/';

const timeFmt = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });

type Problem = { title: string; message: string };

function problemOf(e: unknown): Problem {
  if (e instanceof ApiError) {
    if (e.code === 'invalid_credentials') {
      return { title: 'Nesprávný e-mail nebo heslo', message: 'Zkontrolujte je a zkuste to znovu. Po 5 pokusech přihlášení na 10 minut zamkneme.' };
    }
    if (e.code === 'login_locked' && typeof e.extra.lockedUntil === 'string') {
      return { title: 'Přihlášení je na 10 minut zamčené', message: `Zkuste to znovu v ${timeFmt.format(new Date(e.extra.lockedUntil))}, nebo si nastavte nové heslo.` };
    }
    return { title: 'Přihlášení se nepovedlo', message: e.message };
  }
  return { title: 'Přihlášení se nepovedlo', message: 'Zkuste to prosím znovu.' };
}

/** A01 Přihlášení, U08 chybné heslo (+ lockout, not designed: T-957 proposal). */
export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const login = useLogin();
  const forgot = useForgotPassword();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!email.trim()) next.email = 'Vyplňte e-mail.';
    else if (!EMAIL_RE.test(email.trim())) next.email = 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
    if (!password) next.password = 'Vyplňte heslo.';
    setFields(next);
    setProblem(null);
    if (next.email) return emailRef.current?.focus();
    if (next.password) return passwordRef.current?.focus();

    login.mutate(
      { email: email.trim(), password, remember },
      {
        onSuccess: () => navigate(from, { replace: true }),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'validation_failed') {
            setFields(err.fields);
            return;
          }
          setProblem(problemOf(err));
          if (err instanceof ApiError && err.code === 'invalid_credentials') {
            setPassword('');
            setPasswordInvalid(true);
            passwordRef.current?.focus();
          }
        },
      },
    );
  };

  const onForgot = () => {
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setFields({ email: 'Zadejte e-mail, na který vám pošleme odkaz.' });
      emailRef.current?.focus();
      return;
    }
    forgot.mutate(value, {
      onSuccess: () => navigate('/zapomenute-heslo', { state: { email: value } }),
      onError: (err) => setProblem({ title: 'Odkaz se nepodařilo poslat', message: err instanceof ApiError ? err.message : 'Zkuste to prosím znovu.' }),
    });
  };

  return (
    <AuthCard title="Přihlášení do administrace">
      {problem ? (
        <Alert title={problem.title}>{problem.message}</Alert>
      ) : null}
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <Input
          ref={emailRef}
          label="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fields.email}
        />
        <Input
          ref={passwordRef}
          label="Heslo"
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setPasswordInvalid(false);
          }}
          error={fields.password}
          invalid={passwordInvalid}
        />
        <div className={styles.options}>
          <Checkbox label="Zůstat přihlášen 30 dní" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <Button variant="text" onClick={onForgot} loading={forgot.isPending}>
            Zapomenuté heslo
          </Button>
        </div>
        <Button type="submit" fullWidth loading={login.isPending}>
          Přihlásit se
        </Button>
      </form>
      <div className={styles.footerRow}>
        <span className="t-body t-secondary">Tablet v dílně?</span>
        <a className={styles.textLink} href={WORKSHOP_URL}>
          Přihlásit PINem
        </a>
      </div>
    </AuthCard>
  );
}
