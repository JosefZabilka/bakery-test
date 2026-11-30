import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { useMe } from '../../auth/auth';
import { Alert } from '../../ui/Alert';
import { Badge, type Tone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Input } from '../../ui/Input';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { useToast } from '../../ui/Toast';
import { useSaveSettings, useSettingsGroup, useTestEmail } from '../settings/api';
import { emailError, fieldCount, isFreemail, savedLabel, sendingChanges, sendingForm, validateSending, type EmailValues, type GroupResponse, type SendingForm, type SendingKey } from '../settings/model';
import { CardTitle, focusFirstError, LeaveGuard, LoadError, MobileSaveBar, PageAlert, SettingsHeader, SettingsSkeleton, versionOf } from '../settings/shared';
import settingsStyles from '../settings/settings.module.css';
import { useEmailTemplates, type SendingMode } from './api';
import { EmailTabs } from './EmailTabs';
import styles from './SendingPage.module.css';

const TITLE = 'E-maily';
const LEAD = 'Jak e-maily zákazníkům odchází a z jaké adresy.';
const NETWORK = 'Spojení se serverem vypadlo. Vyplněné údaje zůstaly, zkuste to znovu.';
const ENCRYPTION = [
  { value: 'ssl', label: 'SSL/TLS (port 465)' },
  { value: 'starttls', label: 'STARTTLS (port 587)' },
  { value: 'none', label: 'Žádné' },
];
const MODE: Record<SendingMode, { tone: Tone; label: string }> = {
  smtp: { tone: 'success', label: 'Odesílá se přes SMTP' },
  mail: { tone: 'success', label: 'Odesílá hosting (mail())' },
  simulation: { tone: 'info', label: 'Zkušební režim' },
  off: { tone: 'danger', label: 'Nic se neodesílá' },
};

/** NS09–NS12: how e-mails leave (SMTP or the hosting's mail()), the sender, and «Odeslat zkušební e-mail». */
export function SendingPage() {
  const settings = useSettingsGroup('email');
  // Outside the form, which remounts after a save («saves first, then sends»).
  const test = useTestEmail();
  const [to, setTo] = useState('');
  useEffect(() => {
    document.title = 'Odesílání e-mailů · Nastavení';
  }, []);
  return settings.isPending ? (
    <SettingsSkeleton title={TITLE} lead={LEAD} label="Načítáme nastavení odesílání…" cards={[2, 3, 2]} />
  ) : settings.isError ? (
    <LoadError title={TITLE} lead={LEAD} what="Nastavení odesílání" retry={() => void settings.refetch()} retrying={settings.isFetching} />
  ) : (
    <SendingFormView key={versionOf(settings.data)} saved={settings.data} tester={{ test, to, setTo }} />
  );
}

type Tester = { test: ReturnType<typeof useTestEmail>; to: string; setTo: (to: string) => void };

function SendingFormView({ saved, tester }: { saved: GroupResponse<EmailValues>; tester: Tester }) {
  const initial = useMemo(() => sendingForm(saved.values), [saved]);
  const [form, setForm] = useState<SendingForm>(initial);
  const [touched, setTouched] = useState<Set<SendingKey>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<string, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const save = useSaveSettings('email');
  const toast = useToast();
  const mode = useEmailTemplates().data?.sending.mode;
  const changes = sendingChanges(form, initial);
  const dirty = Object.keys(changes).length > 0;

  // Server keys → form fields, so a 422 lands on the right input.
  const fromServer: Record<string, SendingKey> = { mail_transport: 'transport', smtp_host: 'host', smtp_port: 'port', smtp_encryption: 'encryption', smtp_user: 'user', smtp_password: 'password', mail_from_name: 'fromName', mail_from_email: 'fromEmail' };
  const mapped = Object.fromEntries(Object.entries(serverErrors).map(([k, v]) => [fromServer[k] ?? k, v]));
  const all = { ...validateSending(form), ...mapped } as Partial<Record<SendingKey, string>>;
  const errors = Object.fromEntries(Object.entries(all).filter(([k]) => submitted || touched.has(k as SendingKey) || k in mapped)) as Partial<Record<SendingKey, string>>;
  const errorCount = Object.keys(errors).length;

  const set = (key: SendingKey, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (Object.keys(serverErrors).length) setServerErrors({});
  };
  const field = (key: Exclude<SendingKey, 'transport' | 'encryption'>) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
    onBlur: () => setTouched((t) => new Set(t).add(key)),
    error: errors[key],
  });

  /** Saves the changed keys; resolves true when saved (or nothing to save). */
  const persist = (): Promise<boolean> => {
    setSubmitted(true);
    if (Object.keys(validateSending(form)).length > 0) {
      focusFirstError();
      return Promise.resolve(false);
    }
    if (!dirty) return Promise.resolve(true);
    setFailed(null);
    return new Promise((resolve) => {
      save.mutate(changes, {
        onSuccess: () => resolve(true),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'validation_failed') {
            setServerErrors(err.fields);
            focusFirstError();
          } else setFailed(err instanceof ApiError && err.status >= 400 && err.status < 500 ? err.message : NETWORK);
          resolve(false);
        },
      });
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || save.isPending) return;
    void persist().then((ok) => {
      if (ok) toast.show({ message: 'Nastavení odesílání uloženo. Ověřte ho zkušebním e-mailem.' });
    });
  };

  const state = {
    dirty,
    saving: save.isPending,
    failed: Boolean(failed),
    savedNote: savedLabel(saved.savedAt),
    mobileNote: errorCount ? `Neuložené změny · opravte ${fieldCount(errorCount)}` : undefined,
  };
  const smtp = form.transport === 'smtp';
  const freemail = form.fromEmail.trim() !== '' && !emailError(form.fromEmail) && isFreemail(form.fromEmail);

  return (
    <form className={settingsStyles.page} onSubmit={submit} noValidate>
      <SettingsHeader title={TITLE} lead={LEAD} state={state} />
      <EmailTabs value="odesilani">
        {mode === 'off' ? (
          <Alert tone="warning" title="Nic se neodesílá">
            Hosting nemá funkci mail() ani sendmail, takže e-maily čekají ve frontě. Vyplňte server SMTP a uložte, pak odejdou.
          </Alert>
        ) : null}
        <div className={settingsStyles.columns}>
          <div className={settingsStyles.column}>
            {failed ? (
              <PageAlert
                title="Změny se nepodařilo uložit"
                action={
                  <Button variant="secondary" onClick={() => void persist()} loading={save.isPending}>
                    Uložit znovu
                  </Button>
                }
              >
                {failed}
              </PageAlert>
            ) : null}

            <Card
              className={settingsStyles.phoneCard}
              title={<CardTitle title="Způsob odesílání" sub="Bez SMTP posílá e-maily hosting sám. SMTP doručuje spolehlivěji." />}
              actions={mode ? <Badge tone={MODE[mode].tone}>{MODE[mode].label}</Badge> : undefined}
            >
              <fieldset className={styles.choices}>
                <legend className="visually-hidden">Způsob odesílání</legend>
                <Radio
                  name="mail_transport"
                  value="smtp"
                  checked={smtp}
                  onChange={() => set('transport', 'smtp')}
                  label={
                    <span className={styles.choice}>
                      <span className="t-body-strong">SMTP</span>
                      <span className="t-small t-secondary">Server e-mailové schránky (údaje dává hosting). E-maily jsou vidět v odeslané poště.</span>
                    </span>
                  }
                />
                <Radio
                  name="mail_transport"
                  value="mail"
                  checked={!smtp}
                  onChange={() => set('transport', 'mail')}
                  label={
                    <span className={styles.choice}>
                      <span className="t-body-strong">Funkce mail() hostingu</span>
                      <span className="t-small t-secondary">Nic se nevyplňuje, e-maily předá hosting. Některé hostingy ji omezují: ověřte ji zkušebním e-mailem.</span>
                    </span>
                  }
                />
              </fieldset>
            </Card>

            {smtp ? (
              <Card className={settingsStyles.phoneCard} title={<CardTitle title="Server SMTP" sub="Údaje k e-mailové schránce najdete v administraci hostingu." />}>
                <div className={settingsStyles.row2}>
                  <Input label="Server SMTP" placeholder="smtp.vas-hosting.cz" autoComplete="off" spellCheck={false} {...field('host')} />
                  <Input label="Port" inputMode="numeric" {...field('port')} />
                </div>
                <div className={settingsStyles.row2}>
                  <Select label="Zabezpečení" value={form.encryption} options={ENCRYPTION} onChange={(e) => set('encryption', e.target.value)} />
                  <Input label="Uživatel" autoComplete="off" spellCheck={false} {...field('user')} />
                </div>
                <div className={settingsStyles.row2}>
                  <Input
                    label="Heslo"
                    type="password"
                    autoComplete="new-password"
                    placeholder={saved.values.smtp_password.set ? '••••••••' : undefined}
                    helper={saved.values.smtp_password.set ? 'Uložené zašifrované. Prázdné pole heslo nemění.' : 'Uložíme ho zašifrované.'}
                    {...field('password')}
                  />
                </div>
              </Card>
            ) : null}

            <Card className={settingsStyles.phoneCard} title={<CardTitle title="Odesílatel" sub="Co zákazník uvidí jako odesílatele. Odpovědi chodí na e-mail pro zákazníky z Pekárny." />}>
              <div className={settingsStyles.row2}>
                <Input label="Jméno odesílatele" autoComplete="organization" {...field('fromName')} />
                <Input
                  label="E-mail odesílatele"
                  type="email"
                  autoComplete="email"
                  helper={freemail ? undefined : 'Adresa na vaší doméně, např. objednavky@vase-pekarna.cz.'}
                  {...field('fromEmail')}
                />
              </div>
              {freemail ? (
                <Alert tone="warning" title="Adresa není na vaší doméně">
                  E-maily z adresy na gmail.com, seznam.cz a podobných skončí u zákazníků ve spamu nebo se vůbec nedoručí. Použijte adresu na doméně pekárny.
                </Alert>
              ) : null}
            </Card>
          </div>

          <div className={settingsStyles.column}>
            <TestEmailCard dirty={dirty} persist={persist} saving={save.isPending} tester={tester} />
            <Card className={settingsStyles.phoneCard} title="Aby e-maily nepadaly do spamu">
              <ul className={styles.tips}>
                <li>Odesílatel musí být na doméně pekárny (ne gmail.com ani seznam.cz).</li>
                <li>
                  Doména má mít záznam <strong>SPF</strong>, který povoluje servery hostingu, např. <code>v=spf1 include:… ~all</code>. Přesnou hodnotu dá hosting; nastavuje se v DNS domény.
                </li>
                <li>Nabízí-li hosting DKIM, zapněte ho.</li>
                <li>Když se e-mail nepodaří odeslat, zůstane ve frontě a zkusí se znovu. Důvod uvidíte ve Zprávách.</li>
              </ul>
            </Card>
          </div>
        </div>
      </EmailTabs>
      <MobileSaveBar state={state} />
      <LeaveGuard dirty={dirty && !save.isPending} what="Změny v nastavení odesílání se ztratí." />
    </form>
  );
}

/** NS10/NS11: saves first (when something changed), then sends right away; the raw error goes into a code box. */
function TestEmailCard({ dirty, persist, saving, tester: { test, to, setTo } }: { dirty: boolean; persist: () => Promise<boolean>; saving: boolean; tester: Tester }) {
  const me = useMe();
  const [toError, setToError] = useState<string | null>(null);
  const address = to.trim() || me.data?.email || '';

  const send = () => {
    const err = to.trim() ? emailError(to) : null;
    setToError(err);
    if (err) return;
    test.reset();
    void persist().then((ok) => {
      if (ok) test.mutate(address);
    });
  };

  const error = test.error instanceof ApiError ? test.error : null;
  const detail = typeof error?.extra.detail === 'string' ? error.extra.detail : '';
  return (
    <Card className={settingsStyles.phoneCard} title={<CardTitle title="Zkušební e-mail" sub={dirty ? 'Nejdřív uloží změny, pak hned odešle.' : 'Odešle se hned, ne přes frontu.'} />}>
      <Input
        label="Poslat na"
        type="email"
        autoComplete="email"
        placeholder={me.data?.email}
        value={to}
        onChange={(e) => {
          setTo(e.target.value);
          setToError(null);
        }}
        error={toError ?? undefined}
        helper="Prázdné = na váš e-mail. Zkuste i adresu u jiné služby (např. Gmail)."
      />
      <Button type="button" variant="secondary" icon="send" onClick={send} loading={test.isPending || saving} className={styles.testButton}>
        {test.isPending ? 'Odesílám…' : 'Odeslat zkušební e-mail'}
      </Button>
      <div aria-live="polite">
        {test.isSuccess ? (
          <Alert tone="success" title={`Zkušební e-mail odešel na ${test.data.to}`}>
            {test.data.mode === 'mail'
              ? 'Hosting ho převzal. Když do pár minut nepřijde, podívejte se do spamu a zkontrolujte záznam SPF, případně přepněte na SMTP.'
              : test.data.mode === 'simulation'
                ? 'Zkušební režim: zachytila ho testovací schránka, ne skutečná pošta.'
                : 'Když do pár minut nepřijde, podívejte se do spamu.'}
          </Alert>
        ) : test.isError ? (
          <div className={styles.result}>
            <Alert title="Zkušební e-mail se nepodařilo odeslat">{test.error instanceof ApiError && test.error.status > 0 ? test.error.message : NETWORK}</Alert>
            {detail ? (
              <>
                <span className="t-small t-secondary">Technické podrobnosti</span>
                <pre className={styles.code}>{detail}</pre>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
