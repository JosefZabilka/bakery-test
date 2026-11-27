import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { useForgotPassword } from '../auth/auth';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { AuthCard } from './AuthCard';
import styles from './AuthCard.module.css';

const RESEND_COOLDOWN_S = 60;

/** A02 Zapomenuté heslo – odkaz odeslán; «Poslat znovu» with a toast and a 60 s cooldown (T-957 proposal). */
export function ForgotSentPage() {
  const email = (useLocation().state as { email?: string } | null)?.email;
  const navigate = useNavigate();
  const forgot = useForgotPassword();
  const toast = useToast();
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  if (!email) return <Navigate to="/prihlaseni" replace />;

  const resend = () => {
    setError(null);
    forgot.mutate(email, {
      onSuccess: () => {
        toast.show({ message: 'Odkaz jsme poslali znovu.' });
        setCooldown(RESEND_COOLDOWN_S);
      },
      onError: (e) => setError(e instanceof ApiError ? e.message : 'Zkuste to prosím znovu.'),
    });
  };

  return (
    <AuthCard title="Zkontrolujte e-mail">
      {error ? <Alert title="Odkaz se nepodařilo poslat">{error}</Alert> : null}
      <p className="t-body t-secondary">
        Pokud v administraci existuje účet s adresou {email}, poslali jsme na ni odkaz pro nastavení nového hesla. Odkaz platí 30 minut.
      </p>
      <Button fullWidth onClick={() => navigate('/prihlaseni')}>
        Zpět na přihlášení
      </Button>
      <div className={styles.footerRow}>
        <span className="t-body t-secondary">E-mail nepřišel?</span>
        <Button variant="text" onClick={resend} loading={forgot.isPending} disabled={cooldown > 0} aria-describedby={cooldown > 0 ? 'resend-wait' : undefined}>
          Poslat znovu
        </Button>
      </div>
      {cooldown > 0 ? (
        <p id="resend-wait" className="t-small t-secondary">
          Znovu poslat můžete za {cooldown} s.
        </p>
      ) : null}
    </AuthCard>
  );
}
