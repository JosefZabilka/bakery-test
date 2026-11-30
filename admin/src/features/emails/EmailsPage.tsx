import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import { relativeMoment } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import { useEmailTemplates, useToggleTemplate, type EmailTemplate } from './api';
import { EmailTabs } from './EmailTabs';
import styles from './EmailsPage.module.css';

const HIGHLIGHT_MS = 6000;

/** N01–N03, N07–N09: the 8 customer e-mails, mandatory ones fixed, optional ones switch instantly with undo. */
export function EmailsPage() {
  const templates = useEmailTemplates();
  const toggle = useToggleTemplate();
  const toast = useToast();
  const [highlight, setHighlight] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'E-maily · Pekárna U Lípy';
  }, []);
  useEffect(() => {
    if (highlight === null) return undefined;
    const t = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(t);
  }, [highlight]);

  const setEnabled = (t: EmailTemplate, enabled: boolean, undo = true) => {
    setBusy(t.key);
    toggle.mutate(
      { templateKey: t.key, enabled },
      {
        onSuccess: () => {
          setHighlight(t.key);
          toast.show(
            enabled
              ? { message: `E-mail „${t.name}“ je zapnutý.` }
              : {
                  message: `E-mail „${t.name}“ je vypnutý. Zákazníkům se teď nic neodesílá.`,
                  ...(undo ? { actionLabel: 'Vrátit', onAction: () => setEnabled(t, true, false) } : {}),
                },
          );
        },
        onError: (e) => toast.show({ message: e instanceof ApiError && e.status < 500 && e.status > 0 ? e.message : 'Změnu se nepodařilo uložit. Zkuste to znovu.' }),
        onSettled: () => setBusy(null),
      },
    );
  };

  const data = templates.data;
  const off = data?.sending.mode === 'off';

  return (
    <div className={styles.page}>
      <PageHeader title="E-maily" lead="Co a kdy pekárna posílá zákazníkům. Změna platí hned pro další odeslané e-maily." />
      <EmailTabs value="sablony">
      {templates.isError ? (
        <div className={styles.errorRow}>
          <Alert title="E-maily se nepodařilo načíst">Zkontrolujte připojení k internetu a zkuste to znovu. Nastavení e-mailů se nezměnilo a e-maily se dál odesílají.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void templates.refetch()} loading={templates.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : templates.isPending ? (
        <TemplatesSkeleton />
      ) : off ? (
        <>
          <Alert tone="warning" title="Nic se neodesílá">
            Zákazníci nedostanou žádný e-mail, dokud odesílání nepropojíte.
          </Alert>
          <div className={styles.card}>
            <EmptyState
              icon="mail"
              title="E-maily se zatím neodesílají"
              action={
                <ButtonLink to="/emaily/odesilani" variant="secondary">
                  Nastavit odesílání
                </ButtonLink>
              }
            >
              Hosting nemá funkci mail() a server SMTP není vyplněný. Zákazníkům se teď nic neodesílá, ani potvrzení rezervace nebo odkaz pro ověření e-mailu. E-maily čekají ve frontě a
              odejdou, jakmile v Odesílání vyplníte server SMTP.
            </EmptyState>
          </div>
        </>
      ) : data ? (
        <>
          {data.allOptionalOff ? (
            <Alert tone="info" title="Volitelné e-maily jsou vypnuté">
              Zákazníci teď dostanou jen 4 povinné e-maily. O potvrzení doručení, připravené rezervaci, cestě ani poděkování se nic neodesílá.
            </Alert>
          ) : null}
          {data.sending.mode === 'simulation' ? (
            <Alert tone="info" title="Odesílání je ve zkušebním režimu">
              E-maily zachytí testovací schránka, zákazníkům nepřijdou. Co se „odeslalo“, uvidíte ve Zprávách.
            </Alert>
          ) : null}
          <div className={styles.card}>
            <table className={styles.table}>
              <caption className="visually-hidden">E-maily zákazníkům</caption>
              <thead>
                <tr>
                  <th scope="col">E-mail</th>
                  <th scope="col" className={styles.whenCol}>
                    Kdy se posílá
                  </th>
                  <th scope="col" className={styles.lastCol}>
                    Naposledy odesláno
                  </th>
                  <th scope="col" className={styles.sendCol}>
                    Odesílat
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.templates.map((t) => {
                  const muted = !t.mandatory && !t.enabled;
                  return (
                    <tr key={t.key} className={[highlight === t.key ? styles.highlight : '', muted ? styles.muted : ''].join(' ')}>
                      <td>
                        <span className={styles.name}>{t.name}</span>
                        <span className={`t-small t-muted ${styles.mobileWhen}`}>{t.trigger}</span>
                      </td>
                      <td className={`${styles.whenCol} ${styles.dim}`}>{t.trigger}</td>
                      <td className={`${styles.lastCol} ${styles.dim}`}>{relativeMoment(t.lastSentAt)}</td>
                      <td className={styles.sendCol}>
                        {t.mandatory ? (
                          <span className={styles.send}>
                            <Badge>Povinný</Badge>
                            <span className="t-small t-muted">nejde vypnout</span>
                          </span>
                        ) : (
                          <span className={styles.send}>
                            <Toggle checked={t.enabled} onChange={(v) => setEnabled(t, v)} label={`Odesílat e-mail ${t.name}`} hideLabel disabled={busy === t.key} />
                            <span className={`t-small ${t.enabled ? 't-secondary' : 't-muted'}`} aria-hidden="true">
                              {t.enabled ? 'Zapnuto' : 'Vypnuto, nic se neodesílá'}
                            </span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="t-small t-muted">Povinné e-maily potřebuje zákazník k účtu a rezervaci, proto nejdou vypnout.</p>
        </>
      ) : null}
      </EmailTabs>
    </div>
  );
}

function TemplatesSkeleton() {
  return (
    <div className={styles.card} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme e-maily…</span>
      <div className={styles.skeletonHead} aria-hidden="true" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <div key={i} className={styles.skeletonRow} aria-hidden="true">
          <span className={styles.skeletonCol}>
            <Skeleton width={220} height={14} />
            <Skeleton width={300} height={10} />
          </span>
          <Skeleton width={240} height={14} />
          <Skeleton width={90} height={14} />
          <Skeleton width={40} height={22} />
        </div>
      ))}
    </div>
  );
}
