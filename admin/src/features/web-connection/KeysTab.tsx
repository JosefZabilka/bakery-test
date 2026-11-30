import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { moment } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { EmptyState } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { Radio } from '../../ui/Radio';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { Textarea } from '../settings/shared';
import { useCreateSiteKey, useRevokeSiteKey, useSaveWebSettings, useSiteKeys, type SiteKey, type WebMode, type WebValues } from './api';
import { CopyButton } from './CopyButton';
import { MODES } from './guide';
import styles from './WebConnection.module.css';

/** Klíče a domény (NS13–NS17): where the website runs, its address, allowed addresses, site keys. */
export function KeysTab({ web, onKeyCreated }: { web: WebValues; onKeyCreated: (secret: string) => void }) {
  return (
    <div className={styles.keysLayout}>
      <WebForm key={JSON.stringify(web)} web={web} />
      <Keys onKeyCreated={onKeyCreated} />
    </div>
  );
}

function WebForm({ web }: { web: WebValues }) {
  const save = useSaveWebSettings();
  const toast = useToast();
  const [mode, setMode] = useState<WebMode>(web.web_mode);
  const [url, setUrl] = useState(web.web_url);
  const [origins, setOrigins] = useState(web.allowed_origins.join('\n'));
  const fields = save.error instanceof ApiError ? save.error.fields : {};

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const list = origins
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean);
    save.mutate({ web_mode: mode, web_url: url.trim(), allowed_origins: list }, { onSuccess: () => toast.show({ message: 'Uloženo.' }) });
  };

  return (
    <form className={styles.card} onSubmit={submit} noValidate aria-labelledby="web-form-title">
      <h2 id="web-form-title" className="t-section-title">
        Web
      </h2>
      {save.isError && Object.keys(fields).length > 0 ? <Alert title="Nastavení se nepodařilo uložit.">Zkontrolujte zvýrazněná pole a zkuste to znovu.</Alert> : null}
      {save.isError && Object.keys(fields).length === 0 ? <Alert title="Nastavení se nepodařilo uložit.">{save.error.message}</Alert> : null}
      <fieldset className={styles.radios}>
        <legend className="t-label">Kde běží váš web?</legend>
        {MODES.map((m) => (
          <Radio key={m.id} name="web-mode" label={m.title} checked={mode === m.id} onChange={() => setMode(m.id)} />
        ))}
        {fields.web_mode ? <p className={styles.fieldError}>{fields.web_mode}</p> : null}
      </fieldset>
      <Input
        label="Adresa webu"
        type="url"
        value={url}
        placeholder="https://pekarna.cz"
        helper="Například https://pekarna.cz. Začíná na https://."
        error={fields.web_url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <Textarea
        label="Povolené adresy"
        rows={4}
        value={origins}
        hint="Weby, které smějí posílat objednávky do pekárny. Jedna adresa na řádek, s https:// a bez lomítka na konci."
        error={fields.allowed_origins}
        onChange={(e) => setOrigins(e.target.value)}
      />
      <div>
        <Button type="submit" loading={save.isPending}>
          Uložit
        </Button>
      </div>
    </form>
  );
}

function Keys({ onKeyCreated }: { onKeyCreated: (secret: string) => void }) {
  const keys = useSiteKeys();
  const revoke = useRevokeSiteKey();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [toRevoke, setToRevoke] = useState<SiteKey | null>(null);
  const active = keys.data?.keys.filter((k) => k.active).length ?? 0;

  return (
    <section className={styles.card} aria-labelledby="keys-title">
      <div className={styles.cardHead}>
        <h2 id="keys-title" className="t-section-title">
          Klíče webu
        </h2>
        <Button icon="key" onClick={() => setCreating(true)} disabled={!keys.data || active >= 10}>
          Nový klíč
        </Button>
      </div>
      {active >= 10 ? <p className="t-small t-secondary">Máte 10 aktivních klíčů, víc nejde. Nepoužívaný klíč nejdřív zneplatněte.</p> : null}
      {keys.isPending ? (
        <SkeletonRows rows={2} label="Načítáme klíče…" />
      ) : keys.isError ? (
        <Alert title="Klíče se nepodařilo načíst">{keys.error.message}</Alert>
      ) : keys.data.keys.length === 0 ? (
        <EmptyState icon="key" title="Zatím nemáte žádný klíč">
          Klíč potřebujete jen pro vlastní web na jiné adrese. Web z balíčku ho nepotřebuje.
        </EmptyState>
      ) : (
        <ul className={styles.keyList}>
          {keys.data.keys.map((k) => (
            <li key={k.id} className={styles.keyRow}>
              <span className={styles.keyText}>
                <span className="t-body-strong">{k.name}</span>
                <code className="t-small">{k.masked}</code>
                <span className="t-small t-secondary">
                  {k.active ? (k.lastUsedAt ? `Naposledy použit ${moment(k.lastUsedAt)}${k.lastOrigin ? ` z adresy ${k.lastOrigin}` : ''}` : 'Zatím nepoužit') : `Zneplatněn ${k.revokedAt ? moment(k.revokedAt) : ''}`}
                </span>
              </span>
              <Badge tone={k.kind === 'live' ? 'info' : 'neutral'}>{k.kind === 'live' ? 'Ostrý' : 'Testovací'}</Badge>
              {k.active ? (
                <Button variant="text" className={styles.revoke} onClick={() => setToRevoke(k)}>
                  Zneplatnit
                </Button>
              ) : (
                <Badge tone="neutral">Zneplatněný</Badge>
              )}
            </li>
          ))}
        </ul>
      )}

      {creating ? (
        <NewKeyDialog
          onClose={() => setCreating(false)}
          onCreated={(secret) => {
            onKeyCreated(secret);
          }}
        />
      ) : null}

      <Dialog
        open={toRevoke !== null}
        onClose={() => setToRevoke(null)}
        title={`Zneplatnit klíč „${toRevoke?.name ?? ''}“?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setToRevoke(null)} disabled={revoke.isPending}>
              Nechat klíč
            </Button>
            <Button
              variant="danger"
              loading={revoke.isPending}
              onClick={() =>
                toRevoke &&
                revoke.mutate(toRevoke.id, {
                  onSuccess: () => {
                    toast.show({ message: `Klíč ${toRevoke.name} je zneplatněný.` });
                    setToRevoke(null);
                  },
                })
              }
            >
              Zneplatnit klíč
            </Button>
          </>
        }
      >
        <p className="t-body t-secondary">Web, který tento klíč používá, přestane posílat objednávky. Zneplatnění nejde vzít zpět.</p>
        {revoke.isError ? <Alert title="Klíč se nepodařilo zneplatnit">{revoke.error.message}</Alert> : null}
      </Dialog>
    </section>
  );
}

function NewKeyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (secret: string) => void }) {
  const create = useCreateSiteKey();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'live' | 'test'>('live');
  const [nameError, setNameError] = useState<string | undefined>();
  const secret = create.data?.secret ?? null;
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setNameError('Pojmenujte klíč, ať ho poznáte.');
    setNameError(undefined);
    create.mutate(
      { name: name.trim(), kind },
      {
        onSuccess: (d) => onCreated(d.secret),
        onError: (err) => {
          if (err instanceof ApiError && err.fields.name) setNameError(err.fields.name);
        },
      },
    );
  };
  return (
    <Dialog
      open
      width={520}
      onClose={onClose}
      title={secret ? 'Klíč je vytvořený' : 'Nový klíč'}
      footer={
        secret ? (
          <Button onClick={onClose}>Hotovo</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
              Zrušit
            </Button>
            <Button type="submit" form="new-key" loading={create.isPending}>
              Vytvořit klíč
            </Button>
          </>
        )
      }
    >
      {secret ? (
        <div className={styles.secret}>
          <Alert tone="warning" title="Klíč vidíte jen teď.">
            Zkopírujte ho a uložte. Později už ho zobrazit nejde. Návod ho teď používá ve svých ukázkách.
          </Alert>
          <code className={styles.secretValue}>{secret}</code>
          <CopyButton variant="secondary" text={secret} what="nový klíč" />
        </div>
      ) : (
        <form id="new-key" className={styles.dialogForm} onSubmit={submit} noValidate>
          <Input ref={nameRef} label="Název klíče" value={name} placeholder="Hlavní web" error={nameError} onChange={(e) => setName(e.target.value)} />
          <fieldset className={styles.radios}>
            <legend className="t-label">Druh</legend>
            <Radio name="key-kind" label="Ostrý (pro web se zákazníky)" checked={kind === 'live'} onChange={() => setKind('live')} />
            <Radio name="key-kind" label="Testovací (pro zkoušky; zatím funguje stejně jako ostrý)" checked={kind === 'test'} onChange={() => setKind('test')} />
          </fieldset>
          {create.isError && !nameError ? <Alert title="Klíč se nepodařilo vytvořit">{create.error.message}</Alert> : null}
        </form>
      )}
    </Dialog>
  );
}
