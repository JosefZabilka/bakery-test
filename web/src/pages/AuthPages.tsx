import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { auth, signedIn, useMe } from '../account/api';
import { passwordOk, passwordRules, tokenFromHash } from '../account/password';
import { RETURN_PARAM, safeReturnTo } from '../account/returnTo';
import { formatCountdown, useCountdown } from '../account/useCountdown';
import { ApiError } from '../api/client';
import { errorSummaryTitle, validateField } from '../checkout/validate';
import { usePageMeta } from '../lib/usePageMeta';
import { useNoReferrer } from '../lib/usePrivatePage';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/icons';
import { Input, PasswordInput } from '../ui/Input';
import { Picture } from '../ui/Picture';
import styles from './AuthPages.module.css';

const RESEND_SECONDS = 60;
const CHECKOUT_PATHS = ['/kosik', '/vyzvednuti', '/kontakt'];

// ---------------------------------------------------------------------------------------------
// Shared layout and parts

/** Form column (440) + the shop photo half on desktop; no footer (Auth v5 layout). */
function AuthLayout({ children, message = false }: { children: ReactNode; message?: boolean }) {
  return (
    <div className={`${styles.layout} ${message ? styles.message : ''}`}>
      <div className={styles.col}>
        <div className={styles.form}>{children}</div>
      </div>
      <div className={styles.photo}>
        <Picture name="shop" widths={[640, 1280]} sizes="50vw" alt="" width={1280} height={960} />
      </div>
    </div>
  );
}

/** Message screens (06, 11, 12, 14, 15): icon tile, focused H1, lead. */
function MessageHead({ tone, icon, title, children }: { tone: 'info' | 'ok' | 'warn'; icon: IconName; title: string; children?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), [title]);
  return (
    <>
      <span className={`${styles.tile} ${styles[tone]}`} aria-hidden="true">
        <Icon name={icon} size={32} />
      </span>
      <h1 ref={ref} tabIndex={-1} className={styles.h1}>
        {title}
      </h1>
      {children ? <p className={styles.lead}>{children}</p> : null}
    </>
  );
}

function Divider({ label }: { label: string }) {
  return <p className={styles.divider}>{label}</p>;
}

function PasswordRules({ password }: { password: string }) {
  return (
    <ul className={styles.rules} aria-live="polite" aria-label="Pravidla hesla">
      {passwordRules(password).map((r) => (
        <li key={r.key} className={`${styles.rule} ${r.ok ? styles.ruleOk : ''}`}>
          <Icon name={r.ok ? 'check' : 'radio_button_unchecked'} size={20} />
          <span>
            {r.label}
            <span className="visually-hidden">{r.ok ? ', splněno' : ', nesplněno'}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** «Heslo je krátké a chybí v něm číslice.» from the rules that fail. */
export function passwordError(password: string): string | undefined {
  if (password === '') return 'Vyplňte heslo.';
  const rules = passwordRules(password);
  const short = !rules[0]!.ok;
  const missing = rules.slice(1).filter((r) => !r.ok).map((r) => (r.key === 'letter' ? 'písmeno' : 'číslice'));
  if (!short && missing.length === 0) return undefined;
  const what = missing.join(' a ');
  if (short && what) return `Heslo je krátké a chybí v něm ${what}.`;
  if (short) return 'Heslo je krátké.';
  return `V hesle chybí ${what}.`;
}

function useReturnTo(): string {
  const [params] = useSearchParams();
  return safeReturnTo(params.get(RETURN_PARAM));
}

function withReturn(path: string, returnTo: string): string {
  return returnTo === '/ucet' ? path : `${path}?${RETURN_PARAM}=${encodeURIComponent(returnTo)}`;
}

/** Resend line with the 60 s countdown, then a «Poslat odkaz znovu» link (not drawn, Bragi's proposal). */
function ResendLine({ onResend }: { onResend: () => Promise<number | void> }) {
  const { left, restart } = useCountdown(RESEND_SECONDS);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [error, setError] = useState<string | null>(null);
  const resend = async () => {
    setBusy(true);
    setError(null);
    try {
      const after = await onResend();
      restart(typeof after === 'number' ? after : RESEND_SECONDS);
      setAnnounce('Poslali jsme nový odkaz.');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Odkaz se nepodařilo poslat. Zkuste to prosím znovu.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className={styles.small}>
        {left > 0
          ? `Nic nepřišlo? Podívejte se do složky Hromadné nebo Spam. Nový odkaz můžete poslat za ${formatCountdown(left)}.`
          : 'Nic nepřišlo? Podívejte se do složky Hromadné nebo Spam.'}
      </p>
      <p className="visually-hidden" role="status">
        {announce}
      </p>
      {error ? <Alert type="error" title={error} /> : null}
      {left === 0 ? (
        <button type="button" className={styles.link} onClick={() => void resend()} disabled={busy}>
          {busy ? 'Posíláme…' : 'Poslat odkaz znovu'}
        </button>
      ) : null}
    </>
  );
}

function networkOr(e: unknown, fallback = 'Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to znovu.'): string {
  return e instanceof ApiError && e.status !== 0 && e.status < 500 ? e.message : fallback;
}

function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });
}

// ---------------------------------------------------------------------------------------------
// WA-M01–WA-M04 Přihlášení (+ locked 15 min)

type LoginProblem = { kind: 'wrong' } | { kind: 'locked'; until: string } | { kind: 'other'; message: string };

export function LoginPage() {
  usePageMeta('Přihlášení', { noindex: true, description: 'Přihlaste se a mějte své rezervace a oblíbené pečivo po ruce.' });
  const me = useMe();
  const returnTo = useReturnTo();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState(() => (location.state as { email?: string } | null)?.email ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [problem, setProblem] = useState<LoginProblem | null>(null);
  const [sending, setSending] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const lockedUntil = problem?.kind === 'locked' ? Date.parse(problem.until) : 0;
  const locked = lockedUntil > now;

  useEffect(() => {
    if (!lockedUntil) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [lockedUntil]);

  if (me.data) return <Navigate to={returnTo} replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || locked) return;
    const found = { email: email.trim() === '' ? 'Vyplňte e-mail.' : undefined, password: password === '' ? 'Vyplňte heslo.' : undefined };
    setErrors(found);
    if (found.email || found.password) return;
    setSending(true);
    setProblem(null);
    try {
      const { customer } = await auth.login(email.trim(), password);
      signedIn(queryClient, customer);
      void navigate(returnTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_credentials') {
        setProblem({ kind: 'wrong' });
        setErrors({ password: 'Heslo k tomuto e-mailu nesedí. Po 5 chybných pokusech přihlášení na 15 minut zablokujeme.' });
        requestAnimationFrame(() => passwordRef.current?.focus());
      } else if (err instanceof ApiError && err.code === 'login_locked' && typeof err.extra.lockedUntil === 'string') {
        setNow(Date.now());
        setProblem({ kind: 'locked', until: err.extra.lockedUntil });
        setErrors({});
        requestAnimationFrame(() => alertRef.current?.focus());
      } else {
        setProblem({ kind: 'other', message: networkOr(err) });
        requestAnimationFrame(() => alertRef.current?.focus());
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthLayout>
      <h1 className={styles.h1}>Přihlášení</h1>
      {problem && (problem.kind !== 'locked' || locked) ? (
        <div ref={alertRef} tabIndex={-1} className={styles.focusTarget}>
          {problem.kind === 'wrong' ? (
            <Alert type="error" title="E-mail nebo heslo nesedí">
              Zkontrolujte, jestli nemáte zapnutý Caps Lock. Heslo si můžete zobrazit ikonou oka, nebo si nastavit nové.
            </Alert>
          ) : problem.kind === 'locked' ? (
            <Alert type="error" title="Přihlášení je na 15 minut zablokované">
              {`Zadali jste 5× špatné heslo. Zkuste to znovu v ${hhmm(problem.until)}, nebo si nastavte nové heslo.`}
            </Alert>
          ) : (
            <Alert type="error" title={problem.message} />
          )}
        </div>
      ) : (
        <p className={styles.lead}>Přihlaste se e-mailem a heslem, které jste si zvolili při registraci.</p>
      )}
      <form onSubmit={(e) => void onSubmit(e)} method="post" noValidate className={styles.form} aria-busy={sending || undefined}>
        <Input
          label="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          required
          readOnly={sending}
          value={email}
          error={errors.email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (errors.email) setErrors({ ...errors, email: undefined });
          }}
        />
        <PasswordInput
          ref={passwordRef}
          label="Heslo"
          name="password"
          autoComplete="current-password"
          required
          readOnly={sending}
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors({ ...errors, password: undefined });
          }}
        />
        <Link to={withReturn('/zapomenute-heslo', returnTo)} state={{ email: email.trim() }} className={styles.link}>
          Zapomněli jste heslo?
        </Link>
        <Button type="submit" fullWidth loading={sending} disabled={locked}>
          {sending ? 'Přihlašujeme…' : 'Přihlásit se'}
        </Button>
      </form>
      <Divider label="Ještě nemáte účet?" />
      <ButtonLink to={withReturn('/registrace', returnTo)} variant="secondary" fullWidth>
        Vytvořit účet
      </ButtonLink>
      <p className={styles.small}>Rezervovat můžete i bez účtu. S účtem uvidíte všechny své rezervace a objednáte znovu jedním klepnutím.</p>
    </AuthLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// WA-M05 / WA-M06 Zapomenuté heslo

export function ForgotPasswordPage() {
  usePageMeta('Zapomenuté heslo', { noindex: true, description: 'Pošleme vám odkaz na nastavení nového hesla.' });
  const location = useLocation();
  const returnTo = useReturnTo();
  const [email, setEmail] = useState(() => (location.state as { email?: string } | null)?.email ?? '');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const send = async (to: string) => (await auth.forgotPassword(to)).resendAfter;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const v = email.trim();
    const invalid = v === '' ? 'Vyplňte e-mail, na který vám pošleme odkaz.' : validateField('email', v);
    setError(invalid);
    if (invalid) return;
    setSending(true);
    setProblem(null);
    try {
      await send(v);
      setSentTo(v);
    } catch (err) {
      if (err instanceof ApiError && err.fields.email) setError(err.fields.email);
      else setProblem(networkOr(err));
    } finally {
      setSending(false);
    }
  };

  if (sentTo) {
    return (
      <AuthLayout message>
        <MessageHead tone="info" icon="mark_email_unread" title="Podívejte se do e-mailu">
          {`Pokud u nás máte účet s e-mailem ${sentTo}, poslali jsme na něj odkaz na nové heslo. Platí 60 minut.`}
        </MessageHead>
        <ResendLine onResend={() => send(sentTo)} />
        <ButtonLink to={withReturn('/prihlaseni', returnTo)} fullWidth>
          Zpět na přihlášení
        </ButtonLink>
        <button type="button" className={styles.link} onClick={() => setSentTo(null)}>
          Zadat jiný e-mail
        </button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <Link to={withReturn('/prihlaseni', returnTo)} state={{ email: email.trim() }} className={styles.link}>
        <Icon name="arrow_back" size={20} /> Zpět na přihlášení
      </Link>
      <h1 className={styles.h1}>Zapomenuté heslo</h1>
      {problem ? <Alert type="error" title={problem} /> : <p className={styles.lead}>Napište e-mail, se kterým se přihlašujete. Pošleme vám na něj odkaz, přes který si nastavíte nové heslo.</p>}
      <form onSubmit={(e) => void onSubmit(e)} noValidate className={styles.form} aria-busy={sending || undefined}>
        <Input
          label="E-mail"
          type="email"
          name="email"
          autoComplete="email"
          required
          readOnly={sending}
          value={email}
          error={error}
          onChange={(e) => {
            setEmail(e.target.value);
            if (error) setError(undefined);
          }}
        />
        <Button type="submit" fullWidth loading={sending}>
          {sending ? 'Posíláme…' : 'Poslat odkaz'}
        </Button>
      </form>
    </AuthLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// WA-M07–WA-M11 Registrace

type RegisterFields = { name: string; email: string; password: string; phone: string };
type RegisterErrors = Partial<Record<keyof RegisterFields, string>>;

function registerFieldError(field: keyof RegisterFields, value: string): string | undefined {
  if (field === 'password') return passwordError(value);
  if (field === 'email' && value.trim() === '') return 'Vyplňte e-mail, na který vám pošleme potvrzení.';
  return validateField(field, value);
}

const FIELD_NAME: Record<keyof RegisterFields, string> = { name: 'jméno', email: 'e-mail', password: 'heslo', phone: 'telefon' };

/** «Chybí jméno a e-mail. Heslo ještě nesplňuje pravidla níže.» from the real errors. */
export function registerSummary(values: RegisterFields, errors: RegisterErrors): string {
  const keys = (Object.keys(errors) as (keyof RegisterFields)[]).filter((k) => errors[k]);
  const empty = keys.filter((k) => k !== 'password' && values[k].trim() === '').map((k) => FIELD_NAME[k]);
  const wrong = keys.filter((k) => k !== 'password' && values[k].trim() !== '').map((k) => FIELD_NAME[k]);
  const parts: string[] = [];
  if (empty.length) parts.push(`Chybí ${empty.join(' a ')}.`);
  if (wrong.length) parts.push(`Opravte ${wrong.join(' a ')}.`);
  if (errors.password) parts.push(values.password === '' ? 'Chybí heslo.' : 'Heslo ještě nesplňuje pravidla níže.');
  return parts.join(' ');
}

export function RegisterPage() {
  usePageMeta('Vytvořit účet', { noindex: true, description: 'Vytvořte si účet a rezervujte si pečivo na pár kliknutí.' });
  const me = useMe();
  const returnTo = useReturnTo();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<RegisterFields>({ name: '', email: '', password: '', phone: '' });
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [summary, setSummary] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [takenEmail, setTakenEmail] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [created, setCreated] = useState<{ name: string; email: string } | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  if (created) return <RegisteredMessage email={created.email} returnTo={returnTo} />;
  if (me.data) return <Navigate to={returnTo} replace />;

  const taken = takenEmail !== null && takenEmail === values.email.trim();

  const field = (name: keyof RegisterFields) => ({
    name,
    value: values[name],
    error: name === 'email' && taken ? 'S tímto e-mailem už u nás účet máte.' : errors[name],
    readOnly: sending,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = { ...values, [name]: e.target.value };
      setValues(next);
      if (errors[name]) setErrors({ ...errors, [name]: registerFieldError(name, e.target.value) });
    },
    onBlur: () => {
      if (values[name].trim() !== '' || errors[name]) setErrors((x) => ({ ...x, [name]: registerFieldError(name, values[name]) }));
    },
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const found: RegisterErrors = {};
    (['name', 'email', 'password', 'phone'] as const).forEach((k) => {
      const msg = registerFieldError(k, values[k]);
      if (msg) found[k] = msg;
    });
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) {
      setSummary(true);
      requestAnimationFrame(() => alertRef.current?.focus());
      return;
    }
    setSummary(false);
    setSending(true);
    try {
      const { customer } = await auth.register({ name: values.name.trim(), email: values.email.trim(), password: values.password, ...(values.phone.trim() ? { phone: values.phone.trim() } : {}) });
      setCreated({ name: customer.name, email: customer.email });
      signedIn(queryClient, customer);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'email_taken') {
        setTakenEmail(values.email.trim());
        requestAnimationFrame(() => alertRef.current?.focus());
      } else if (err instanceof ApiError && err.code === 'validation_failed' && Object.keys(err.fields).length) {
        const fromApi: RegisterErrors = {};
        (['name', 'email', 'password', 'phone'] as const).forEach((k) => {
          if (err.fields[k]) fromApi[k] = err.fields[k];
        });
        setErrors(fromApi);
        setSummary(true);
        requestAnimationFrame(() => alertRef.current?.focus());
      } else {
        setProblem(networkOr(err));
        requestAnimationFrame(() => alertRef.current?.focus());
      }
    } finally {
      setSending(false);
    }
  };

  const errorCount = Object.values(errors).filter(Boolean).length;
  return (
    <AuthLayout>
      <h1 className={styles.h1}>Vytvořit účet</h1>
      <div ref={alertRef} tabIndex={-1} className={styles.focusTarget}>
        {taken ? (
          <Alert type="error" title="Tento e-mail už u nás účet má">
            Přihlaste se k němu. Pokud si heslo nepamatujete, nastavte si nové. Jiný e-mail můžete napsat do pole níže.
          </Alert>
        ) : problem ? (
          <Alert type="error" title={problem} />
        ) : summary && errorCount > 0 ? (
          <Alert type="error" title={errorSummaryTitle(errorCount)}>
            {registerSummary(values, errors)}
          </Alert>
        ) : (
          <p className={styles.lead}>Uložíme si vaše údaje, ať je při rezervaci nemusíte vyplňovat.</p>
        )}
      </div>
      <form onSubmit={(e) => void onSubmit(e)} noValidate className={styles.form} aria-busy={sending || undefined}>
        <Input label="Jméno a příjmení" autoComplete="name" placeholder="např. Jana Nováková" required {...field('name')} />
        <Input label="E-mail" type="email" autoComplete="email" placeholder="např. jana@seznam.cz" helper="Na něj pošleme potvrzení rezervací." required {...field('email')} />
        <div className={styles.pwd}>
          <PasswordInput label="Heslo" autoComplete="new-password" required {...field('password')} />
          <PasswordRules password={values.password} />
        </div>
        {taken ? (
          <>
            <ButtonLink to={withReturn('/prihlaseni', returnTo)} state={{ email: values.email.trim() }} fullWidth>
              Přihlásit se tímto e-mailem
            </ButtonLink>
            <ButtonLink to={withReturn('/zapomenute-heslo', returnTo)} state={{ email: values.email.trim() }} variant="secondary" fullWidth>
              Nastavit nové heslo
            </ButtonLink>
          </>
        ) : (
          <>
            <Input label="Telefon (nepovinné)" type="tel" inputMode="tel" autoComplete="tel" placeholder="např. 777 123 456" helper="Zavoláme jen, když se s objednávkou něco změní." {...field('phone')} />
            <p className={styles.small}>
              Vytvořením účtu souhlasíte s <Link to="/obchodni-podminky">obchodními podmínkami</Link>. Osobní údaje zpracováváme podle{' '}
              <Link to="/ochrana-osobnich-udaju">zásad ochrany osobních údajů</Link>.
            </p>
            <Button type="submit" fullWidth loading={sending}>
              {sending ? 'Vytváříme účet…' : 'Vytvořit účet'}
            </Button>
          </>
        )}
      </form>
      {taken ? null : (
        <>
          <Divider label="Už u nás účet máte?" />
          <ButtonLink to={withReturn('/prihlaseni', returnTo)} variant="secondary" fullWidth>
            Přihlásit se
          </ButtonLink>
        </>
      )}
    </AuthLayout>
  );
}

/** WA-M11: signed in, the verification link is on its way. No automatic vocative (Bragi's note). */
function RegisteredMessage({ email, returnTo }: { email: string; returnTo: string }) {
  const fromCheckout = CHECKOUT_PATHS.includes(returnTo);
  return (
    <AuthLayout message>
      <MessageHead tone="info" icon="mark_email_unread" title="Účet je hotový">
        {`Ještě potvrďte e-mail: na ${email} jsme poslali odkaz. Rezervovat můžete hned, odkaz platí 24 hodin.`}
      </MessageHead>
      <ResendLine onResend={async () => (await auth.resendVerification()).resendAfter} />
      <ButtonLink to={fromCheckout ? returnTo : '/nabidka'} fullWidth>
        {fromCheckout ? 'Dokončit rezervaci' : 'Vybrat pečivo'}
      </ButtonLink>
      <ButtonLink to="/ucet" variant="secondary" fullWidth>
        Do profilu
      </ButtonLink>
    </AuthLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// Links from e-mails: the token sits in the hash; read it once and drop it from the address bar.

function useHashToken(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => tokenFromHash(location.hash));
  useEffect(() => {
    if (location.hash) void navigate({ pathname: location.pathname, search: location.search, hash: '' }, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);
  return token;
}

// WA-M12 E-mail potvrzený (+ expired / invalid link, Bragi's proposal)
export function VerifyEmailPage() {
  usePageMeta('Potvrzení e-mailu', { noindex: true });
  useNoReferrer();
  const token = useHashToken();
  const me = useMe();
  const queryClient = useQueryClient();
  // A query, not an effect: one POST per token even when React mounts twice.
  const verify = useQuery({
    queryKey: ['verify-email', token],
    queryFn: () => auth.verifyEmail(token ?? ''),
    enabled: token !== null,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (verify.isSuccess) void queryClient.invalidateQueries({ queryKey: ['me'] });
  }, [verify.isSuccess, queryClient]);

  const error = verify.error instanceof ApiError ? verify.error : null;
  if (!token || (error && [404, 410].includes(error.status))) return <VerifyLinkExpired signedIn={!!me.data} />;
  if (verify.isPending) {
    return (
      <AuthLayout message>
        <p className={styles.spinner} role="status">
          <Icon name="progress_activity" size={24} spin /> Ověřujeme e-mail…
        </p>
      </AuthLayout>
    );
  }
  if (verify.isError) {
    return (
      <AuthLayout message>
        <Alert type="error" title="E-mail se nepodařilo potvrdit">
          Zkontrolujte připojení a zkuste to znovu.
        </Alert>
        <Button variant="secondary" icon="refresh" loading={verify.isFetching} onClick={() => void verify.refetch()}>
          Zkusit znovu
        </Button>
      </AuthLayout>
    );
  }
  const email = me.data?.email;
  return (
    <AuthLayout message>
      <MessageHead tone="ok" icon="check" title="E-mail je potvrzený">
        {`Děkujeme. Potvrzení rezervací a zprávu, až bude pečivo připravené, vám budeme posílat na ${email ?? 'tento e-mail'}.`}
      </MessageHead>
      <ButtonLink to="/nabidka" fullWidth>
        Vybrat pečivo
      </ButtonLink>
      <ButtonLink to="/ucet" variant="secondary" fullWidth>
        Do profilu
      </ButtonLink>
    </AuthLayout>
  );
}

function VerifyLinkExpired({ signedIn: isSignedIn }: { signedIn: boolean }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const navigate = useNavigate();
  const resend = async () => {
    if (!isSignedIn) {
      void navigate(`/prihlaseni?${RETURN_PARAM}=${encodeURIComponent('/ucet')}`);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await auth.resendVerification();
      setSent(true);
    } catch (e) {
      setProblem(networkOr(e));
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <AuthLayout message>
        <MessageHead tone="info" icon="mark_email_unread" title="Poslali jsme nový odkaz">
          Podívejte se do e-mailu. Odkaz platí 24 hodin.
        </MessageHead>
        <ResendLine onResend={async () => (await auth.resendVerification()).resendAfter} />
        <ButtonLink to="/ucet" variant="secondary" fullWidth>
          Do profilu
        </ButtonLink>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout message>
      <MessageHead tone="warn" icon="link_off" title="Odkaz už neplatí">
        Odkaz na potvrzení e-mailu platí 24 hodin. Pošleme vám nový, přijde do pár vteřin.
      </MessageHead>
      {problem ? <Alert type="error" title={problem} /> : null}
      <Button fullWidth loading={busy} onClick={() => void resend()}>
        {isSignedIn ? 'Poslat nový odkaz' : 'Přihlásit se a poslat nový odkaz'}
      </Button>
      <ButtonLink to="/ucet" variant="secondary" fullWidth>
        Do profilu
      </ButtonLink>
    </AuthLayout>
  );
}

// WA-M13–WA-M15 Nové heslo
export function NewPasswordPage() {
  usePageMeta('Nové heslo', { noindex: true });
  useNoReferrer();
  const token = useHashToken();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [state, setState] = useState<'form' | 'expired' | 'done'>(token ? 'form' : 'expired');
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || !token) return;
    if (!passwordOk(password)) {
      setError(password === '' ? 'Vyplňte nové heslo.' : 'Heslo ještě nesplňuje pravidla níže.');
      return;
    }
    setSending(true);
    setProblem(null);
    try {
      const { customer } = await auth.resetPassword(token, password);
      signedIn(queryClient, customer);
      setState('done');
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) setState('expired');
      else if (err instanceof ApiError && err.fields.password) setError(err.fields.password);
      else setProblem(networkOr(err));
    } finally {
      setSending(false);
    }
  };

  if (state === 'expired') {
    return (
      <AuthLayout message>
        <MessageHead tone="warn" icon="link_off" title="Odkaz už neplatí">
          Odkaz na nové heslo platí 60 minut a dá se použít jen jednou. Pošlete si nový, přijde do pár vteřin.
        </MessageHead>
        <ButtonLink to="/zapomenute-heslo" fullWidth>
          Poslat nový odkaz
        </ButtonLink>
        <ButtonLink to="/prihlaseni" variant="secondary" fullWidth>
          Zpět na přihlášení
        </ButtonLink>
      </AuthLayout>
    );
  }
  if (state === 'done') {
    return (
      <AuthLayout message>
        <MessageHead tone="ok" icon="check" title="Heslo je změněné">
          Jste přihlášení. Na ostatních zařízeních jsme vás pro jistotu odhlásili.
        </MessageHead>
        <ButtonLink to="/ucet" fullWidth>
          Moje rezervace
        </ButtonLink>
        <ButtonLink to="/nabidka" variant="secondary" fullWidth>
          Vybrat pečivo
        </ButtonLink>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      <h1 className={styles.h1}>Nastavte si nové heslo</h1>
      {problem ? <Alert type="error" title={problem} /> : <p className={styles.lead}>Po uložení vás přihlásíme a na ostatních zařízeních odhlásíme.</p>}
      <form onSubmit={(e) => void onSubmit(e)} noValidate className={styles.form} aria-busy={sending || undefined}>
        <div className={styles.pwd}>
          <PasswordInput
            label="Nové heslo"
            name="new-password"
            autoComplete="new-password"
            required
            readOnly={sending}
            value={password}
            error={error}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError(undefined);
            }}
          />
          <PasswordRules password={password} />
        </div>
        <Button type="submit" fullWidth loading={sending}>
          {sending ? 'Ukládáme…' : 'Uložit nové heslo'}
        </Button>
      </form>
    </AuthLayout>
  );
}
