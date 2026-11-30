import { useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { ApiError } from '../../api/client';
import { moment } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge, type Tone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { useCheckConnection, type ConnectionResponse, type ConnectionState, type WebMode, type WebValues } from './api';
import { CodeBlock, CopyButton } from './CopyButton';
import {
  BANNERS,
  buttonSnippet,
  configSnippet,
  FAQ,
  guideText,
  guideVars,
  MODES,
  publicSettingsUrl,
  settingsSnippet,
  shopLinks,
  skippedSteps,
  STEP_TITLES,
  type GuideVars,
  type StepId,
} from './guide';
import { Rich } from './Rich';
import styles from './WebConnection.module.css';

const STATE_BADGE: Record<ConnectionState, { tone: Tone; label: string }> = {
  not_needed: { tone: 'neutral', label: 'Není potřeba' },
  not_set_up: { tone: 'warning', label: 'Není hotové' },
  waiting: { tone: 'info', label: 'Zatím neověřeno' },
  connected: { tone: 'success', label: 'Funguje' },
};

type Props = {
  data: ConnectionResponse;
  web: WebValues | undefined;
  /** A key created in this session (Klíče a domény): the snippets use it instead of «pk_live_…». */
  siteKey: string | null;
  onOpenKeys: () => void;
};

/** Návod (T-1191 WN01–WN08, copy T-1192): situation, six steps with filled snippets, test, FAQ, installation card. */
export function GuideTab({ data, web, siteKey, onOpenKeys }: Props) {
  const vars = guideVars(data.installation, siteKey);
  const [mode, setMode] = useState<WebMode>(web?.web_mode ?? data.status.mode ?? 'shipped');
  const skipped = skippedSteps(mode);
  const state = data.status.state;
  const done: Partial<Record<StepId, boolean>> = {
    3: Boolean(web?.web_url),
    4: state === 'waiting' || state === 'connected',
    6: state === 'connected',
  };
  const testInput = useRef<HTMLInputElement>(null);

  const goTo = (id: string, focus?: () => void) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    focus?.();
  };
  const banner = BANNERS[state];
  const bannerText =
    state === 'connected'
      ? `Poslední spojení: ${data.status.lastRequestAt ? moment(data.status.lastRequestAt) : '–'}${data.status.lastOrigin ? ` z adresy ${data.status.lastOrigin}` : ''}. Dnes ${reservationsToday(data.status.today.reservations)}.`
      : banner.text;

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <Alert tone={banner.tone} title={banner.title}>
          <p>{bannerText}</p>
          <div className={styles.bannerAction}>
            {state === 'not_needed' ? (
              vars ? (
                <a className={styles.textLink} href={vars.baseUrl} target="_blank" rel="noreferrer">
                  {banner.button}
                  <Icon name="open_in_new" size={16} />
                </a>
              ) : null
            ) : (
              <Button variant="secondary" onClick={() => (state === 'not_set_up' ? goTo('krok-1') : goTo('krok-6', () => testInput.current?.focus({ preventScroll: true })))}>
                {banner.button}
              </Button>
            )}
          </div>
        </Alert>

        {!vars ? (
          <div className={styles.card}>
            <Alert title="Údaje instalace se nenačetly">
              Nevíme adresu systému, a tak pro vás nejde připravit kód. Adresa se bere z ADMIN_URL v souboru api/.env (instalátor ji tam zapisuje). Zkontrolujte ji nebo napište správci serveru.
            </Alert>
            <EmptyState icon="code" title="Kód pro web zatím není">
              Kroky s kódem se ukážou, jakmile bude adresa systému známá.
            </EmptyState>
          </div>
        ) : (
          <>
            <section className={styles.card} id="kde-bezi" aria-labelledby="kde-bezi-title">
              <h2 id="kde-bezi-title" className="t-section-title">
                Kde běží váš web?
              </h2>
              <div className={styles.modes} role="radiogroup" aria-label="Kde běží váš web?">
                {MODES.map((m) => (
                  <label key={m.id} className={`${styles.modeCard} ${mode === m.id ? styles.modeOn : ''}`}>
                    <input type="radio" name="guide-mode" value={m.id} checked={mode === m.id} onChange={() => setMode(m.id)} />
                    <span className="t-body-strong">{m.title}</span>
                    <span className="t-small t-secondary">{m.id === 'same_domain' ? `Např. ${vars.domain}. ${m.text}` : m.text}</span>
                  </label>
                ))}
              </div>
              <p className="t-small t-secondary">
                Na úplně jinou doménu (např. web na <code>pekarna.cz</code>, systém na <code>jina-adresa.cz</code>) systém dát nejde, přihlášení zákazníků by nefungovalo. Subdoména vašeho webu je v pořádku.
              </p>
              <details className={styles.explainer}>
                <summary>Co je doména a subdoména?</summary>
                <p className="t-small t-secondary">
                  Doména je adresa webu, třeba <code>pekarna.cz</code>. Subdoména je „podadresa“ před ní, třeba <code>system.pekarna.cz</code>. Patří pořád vám. Založíte ji u hostingu.
                </p>
              </details>
              {web && mode !== web.web_mode ? (
                <p className={styles.note}>
                  <Icon name="info" size={16} />
                  <span>
                    Návod ukazuje vybranou možnost. Uložená je jiná, změníte ji v <button type="button" className={styles.inlineLink} onClick={onOpenKeys}>Klíče a domény</button>.
                  </span>
                </p>
              ) : null}
            </section>

            <ol className={styles.steps}>
              <Step n={1} skipped={skipped.includes(1)}>
                <ol className={styles.list}>
                  <li>
                    Na počítači rozbalte balíček <code>bakery-website.zip</code>.
                  </li>
                  <li>
                    Otevřete složku <code>www/</code>. Nahrajte <strong>to, co je uvnitř</strong>, do hlavní složky svého webu. Použijte program pro FTP, stejně jako při instalaci.
                  </li>
                  <li>
                    V programu zapněte zobrazení skrytých souborů. Bez souboru <code>.htaccess</code> stránky nepůjdou otevřít.
                  </li>
                </ol>
                <p>
                  Po nahrání otevřete <UrlLink url={vars.baseUrl} />. Měla by se ukázat úvodní stránka pekárny.
                </p>
                <p className={styles.note}>
                  <Icon name="info" size={16} />
                  <span>Máte už vlastní web a nechcete ho nahrazovat? Pokračujte krokem 4. Web z balíčku pak nepotřebujete.</span>
                </p>
              </Step>

              <Step n={2} skipped={skipped.includes(2)}>
                {mode === 'same_domain' ? (
                  <p>
                    <strong>Web a systém na jedné adrese:</strong> nic nedělejte. Soubor <code>config.js</code> nechte, jak je.
                  </p>
                ) : (
                  <>
                    <p>
                      <strong>Systém na subdoméně:</strong> otevřete na nahraném webu soubor <code>config.js</code> (v hlavní složce). Uvnitř je jedna řádka. Nahraďte ji touto a soubor uložte:
                    </p>
                    <CodeBlock label="config.js" code={configSnippet(vars)} />
                    <p>Dejte pozor na tři věci:</p>
                    <ul className={styles.list}>
                      <li>
                        adresa začíná na <code>https://</code>,
                      </li>
                      <li>
                        na konci <strong>není lomítko</strong>,
                      </li>
                      <li>
                        uvozovky jsou rovné (<code>&apos;</code>), ne obloučky (<code>’</code>).
                      </li>
                    </ul>
                    <p>Nic dalšího se nepřekládá ani neinstaluje. Stačí soubor uložit.</p>
                  </>
                )}
              </Step>

              <Step n={3} skipped={skipped.includes(3)} done={done[3]}>
                <ol className={styles.list}>
                  <li>
                    Otevřete záložku <button type="button" className={styles.inlineLink} onClick={onOpenKeys}>Klíče a domény</button>.
                  </li>
                  <li>Vyberte, kde web běží (viz výše).</li>
                  <li>
                    Do <strong>Adresa webu</strong> napište <code>{vars.baseUrl}</code>.
                  </li>
                  <li>
                    Klikněte na <strong>Uložit</strong>.
                  </li>
                </ol>
                <p>Systém si tuhle adresu zapamatuje a bude s ní spolupracovat. E-maily zákazníkům na ni budou odkazovat.</p>
              </Step>

              <Step n={4} skipped={skipped.includes(4)} done={done[4]}>
                <p>
                  Tento krok potřebujete jen tehdy, když vaše stránky běží na <strong>jiné adrese</strong>, než je systém, a objednávky z nich mají chodit do pekárny.
                </p>
                <p>
                  <strong>a) Povolená adresa.</strong> V <button type="button" className={styles.inlineLink} onClick={onOpenKeys}>Klíče a domény</button> přidejte svůj web do <strong>Povolené adresy</strong>:
                </p>
                <CodeBlock label="Povolená adresa" code={vars.origin} />
                <p>Pište vždy s https://, bez lomítka na konci. Můžete jich mít nejvýš 20.</p>
                <p className={styles.note}>
                  <Icon name="info" size={16} />
                  <span>Proč? Prohlížeč smí z cizího webu mluvit se systémem jen tehdy, když je web na seznamu povolených. Je to ochrana, aby objednávky nemohl posílat kdokoliv.</span>
                </p>
                <p>
                  <strong>b) Klíč webu.</strong> Klíč je dlouhé heslo, kterým se váš web systému „představí“.
                </p>
                <ol className={styles.list}>
                  <li>
                    Klikněte na <strong>Nový klíč</strong>, pojmenujte ho (např. „Hlavní web“) a vyberte <strong>Ostrý</strong>.
                  </li>
                  <li>
                    Klíč se ukáže <strong>jen jednou</strong>. Zkopírujte ho a uložte na bezpečné místo.
                  </li>
                  <li>Klíč vložte do svého webu podle ukázky v kroku 5.</li>
                </ol>
                <p>
                  Klíč vypadá takto: <code>{vars.siteKey}</code> (začíná <code>pk_live_</code>). Můžete mít nejvýš 10 aktivních klíčů. Když klíč unikne nebo ho nechcete používat, klikněte u něj na <strong>Zneplatnit</strong>. Zneplatnění nejde vzít zpět, ale nový klíč vytvoříte za chvilku.
                </p>
              </Step>

              <Step n={5} skipped={skipped.includes(5)}>
                <p>
                  <strong>Odkazy na stránky objednávání.</strong> Tyto odkazy můžete dát na tlačítka a do menu svého webu:
                </p>
                <ul className={styles.links} aria-label="Odkazy na stránky objednávání">
                  {shopLinks(vars).map((l) => (
                    <li key={l.url}>
                      <span className="t-small t-secondary">{l.label}</span>
                      <code>{l.url}</code>
                      <CopyButton text={l.url} what={l.label} />
                    </li>
                  ))}
                </ul>
                <p className="t-small t-secondary">
                  <code>nazev-kategorie</code> je adresa kategorie z administrace (Produkty › Kategorie), bez diakritiky a s pomlčkami.
                </p>
                <p>
                  <strong>Tlačítko „Objednat pečivo“</strong> (vložte do stránky tam, kde ho chcete):
                </p>
                <CodeBlock label="Tlačítko HTML" code={buttonSnippet(vars)} />
                <p className="t-small t-secondary">
                  Barvu <code>#8a5a2b</code> změňte na barvu svého webu.
                </p>
                <p>
                  <strong>Ukázka pro programátora: načtení údajů pekárny na vlastním webu.</strong> Jen pokud vám web dělá někdo, kdo umí kód. Vypíše název pekárny a telefon z nastavení v administraci:
                </p>
                <CodeBlock label="Kód JavaScript" code={settingsSnippet(vars)} />
                <p className={styles.note}>
                  <Icon name="info" size={16} />
                  <span>Hotová vkládací okna (widgety) objednávky zatím nemáme. Objednávání probíhá na stránkách výše, odkazem.</span>
                </p>
              </Step>

              <Step n={6} skipped={false} done={done[6]}>
                {mode === 'other_domain' ? <ConnectionTest vars={vars} inputRef={testInput} onOpenKeys={onOpenKeys} /> : null}
                <ol className={styles.list}>
                  <li>Otevřete svůj web v novém okně prohlížeče a projděte nabídku.</li>
                  <li>
                    Udělejte na webu zkušební rezervaci na svůj e-mail. Potom ji najděte v <strong>Rezervacích</strong> a zrušte.
                  </li>
                </ol>
                <p>
                  <strong>Rychlá kontrola ručně:</strong> otevřete v prohlížeči <UrlLink url={publicSettingsUrl(vars)} />. Uvidíte text se jménem vaší pekárny (v hranatých a složených závorkách). To znamená, že systém běží.
                </p>
              </Step>
            </ol>

            <section className={styles.card} id="problemy" aria-labelledby="problemy-title">
              <h2 id="problemy-title" className="t-section-title">
                Když se něco nedaří
              </h2>
              <div className={styles.faq}>
                {FAQ.map((f) => (
                  <details key={f.q} className={styles.faqItem}>
                    <summary>
                      <span className="t-body-strong">{f.q}</span>
                      <Icon name="keyboard_arrow_down" className={styles.faqIcon} />
                    </summary>
                    <p className="t-body t-secondary">
                      <Rich text={f.a} />
                    </p>
                  </details>
                ))}
              </div>
            </section>
          </>
        )}
      </div>

      <aside className={styles.aside} aria-label="Vaše instalace a obsah návodu">
        <section className={styles.card} aria-labelledby="instalace-title">
          <h2 id="instalace-title" className="t-section-title">
            Vaše instalace
          </h2>
          <dl className={styles.facts}>
            <Fact label="Adresa webu" value={vars?.baseUrl ?? null} />
            <Fact label="Adresa systému" value={vars?.apiUrl ?? null} />
            <Fact label="API" value={data.installation.apiUrl} />
            <div className={styles.fact}>
              <dt className="t-small t-secondary">Povolené adresy</dt>
              <dd>{web ? (web.allowed_origins.length > 0 ? web.allowed_origins.join(', ') : 'žádné') : '–'}</dd>
            </div>
            <div className={styles.fact}>
              <dt className="t-small t-secondary">Stav</dt>
              <dd>
                <Badge tone={STATE_BADGE[state].tone}>{STATE_BADGE[state].label}</Badge>
              </dd>
            </div>
          </dl>
        </section>
        {vars ? (
          <>
            <nav className={`${styles.card} ${styles.toc}`} aria-label="Obsah návodu">
              <h2 className="t-section-title">Obsah návodu</h2>
              <ol>
                <li>
                  <a href="#kde-bezi">Kde běží váš web?</a>
                </li>
                {([1, 2, 3, 4, 5, 6] as StepId[]).map((n) => (
                  <li key={n} className={skipped.includes(n) ? styles.tocSkipped : undefined}>
                    <a href={`#krok-${n}`}>{`${n}. ${STEP_TITLES[n]}`}</a>
                  </li>
                ))}
                <li>
                  <a href="#problemy">Když se něco nedaří</a>
                </li>
              </ol>
            </nav>
            <section className={styles.card} aria-labelledby="poslat-title">
              <h2 id="poslat-title" className="t-section-title">
                Pošlete návod správci webu
              </h2>
              <p className="t-small t-secondary">Celý návod jako text, s vaší adresou a kódem. Vložte ho do e-mailu tomu, kdo vám web spravuje.</p>
              <CopyButton variant="secondary" label="Kopírovat celý návod" what="návod pro správce webu" text={guideText(vars, mode)} />
            </section>
          </>
        ) : null}
      </aside>
    </div>
  );
}

function reservationsToday(n: number): string {
  if (n === 0) return 'zatím nepřišla žádná objednávka';
  if (n === 1) return 'přišla 1 objednávka';
  if (n <= 4) return `přišly ${n} objednávky`;
  return `přišlo ${n} objednávek`;
}

function Step({ n, skipped, done = false, children }: { n: StepId; skipped: boolean; done?: boolean; children: ReactNode }) {
  const titleId = useId();
  return (
    <li className={`${styles.card} ${styles.step} ${skipped ? styles.stepSkipped : ''}`} id={`krok-${n}`} aria-labelledby={titleId}>
      <div className={styles.stepHead}>
        <span className={`${styles.stepNo} ${done && !skipped ? styles.stepDone : ''}`} aria-hidden="true">
          {done && !skipped ? <Icon name="check" size={16} /> : n}
        </span>
        <h2 id={titleId} className="t-section-title">
          <span className="visually-hidden">{`Krok ${n}. `}</span>
          {STEP_TITLES[n]}
          {done && !skipped ? <span className="visually-hidden"> (hotovo)</span> : null}
        </h2>
      </div>
      {skipped ? <p className="t-small t-muted">Pro tuhle možnost netřeba.</p> : <div className={styles.stepBody}>{children}</div>}
    </li>
  );
}

function UrlLink({ url }: { url: string }) {
  return (
    <a className={styles.textLink} href={url} target="_blank" rel="noreferrer">
      <code>{url}</code>
      <Icon name="open_in_new" size={16} />
      <span className="visually-hidden"> (otevře se v novém okně)</span>
    </a>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className={styles.fact}>
      <dt className="t-small t-secondary">{label}</dt>
      <dd className={styles.factValue}>
        <code>{value ?? 'neznámá'}</code>
        <CopyButton text={value} what={label} />
      </dd>
    </div>
  );
}

/** WN04/WN05/WN08: «Otestovat napojení» for a page of the bakery's own website. */
function ConnectionTest({ vars, inputRef, onOpenKeys }: { vars: GuideVars; inputRef: RefObject<HTMLInputElement | null>; onOpenKeys: () => void }) {
  const check = useCheckConnection();
  const [url, setUrl] = useState(`${vars.baseUrl}/nabidka`);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFieldError(undefined);
    check.mutate(url.trim(), {
      onError: (err) => {
        if (err instanceof ApiError && err.fields.url) setFieldError(err.fields.url);
      },
    });
  };
  const result = check.data?.check;
  return (
    <div className={styles.test}>
      <p>Napište adresu stránky svého webu, otevřete tu stránku v novém okně prohlížeče, chvíli počkejte a pak klikněte na Otestovat napojení.</p>
      <form className={styles.testForm} onSubmit={submit} noValidate>
        <Input ref={inputRef} label="Adresa stránky vašeho webu" type="url" value={url} error={fieldError} onChange={(e) => setUrl(e.target.value)} />
        <Button type="submit" icon="refresh" loading={check.isPending}>
          {check.isPending ? 'Kontroluji…' : 'Otestovat napojení'}
        </Button>
      </form>
      {check.isError && !fieldError ? <Alert title="Test se nepodařilo spustit">{check.error.message}</Alert> : null}
      {result ? (
        result.ok ? (
          <Alert tone="success" title="Všechno je v pořádku.">
            Web je povolený a poslal správný klíč.
          </Alert>
        ) : !result.allowed ? (
          <Alert title="Adresa není povolená.">
            <p>
              Přidejte <code>{result.origin}</code> do Povolených adres (krok 4a).
            </p>
            <Button variant="secondary" onClick={onOpenKeys}>
              Otevřít Klíče a domény
            </Button>
          </Alert>
        ) : (
          <Alert tone="warning" title="Web zatím neposlal žádný klíč.">
            Vložte klíč do webu (krok 5) a otevřete stránku znovu. Test hledá spojení z posledních 24 hodin.
          </Alert>
        )
      ) : null}
    </div>
  );
}
