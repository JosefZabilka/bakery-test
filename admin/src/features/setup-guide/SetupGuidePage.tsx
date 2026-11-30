import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '../../ui/Alert';
import { Button, ButtonLink } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { useSettingsGroup } from '../settings/api';
import { useWebConnection } from '../web-connection/api';
import { copyText, CopyButton } from '../web-connection/CopyButton';
import wc from '../web-connection/WebConnection.module.css';
import { COLLAPSE_LINES, fill, guideInfo, guideMarkdown, markdownFileName, MISSING, SECTIONS, type Block, type GuideVars, type Section } from './content';
import styles from './SetupGuide.module.css';

/**
 * Průvodce nastavením (T-1204; design T-1203 PG01–PG08 / PGM01–PGM07, copy T-1202): the whole setup in
 * short steps with this installation's addresses, a sticky table of contents, and the same guide as
 * Markdown for AI («Kopírovat pro AI», «Stáhnout .md»). The website part links to Napojení na web.
 */
export function SetupGuidePage() {
  const connection = useWebConnection();
  const bakery = useSettingsGroup('bakery');
  const toast = useToast();
  const [today] = useState(() => new Date());
  const [aiCopied, setAiCopied] = useState(false);

  useEffect(() => {
    document.title = 'Průvodce nastavením · Administrace';
  }, []);
  useEffect(() => {
    if (!aiCopied) return undefined;
    const t = window.setTimeout(() => setAiCopied(false), 2000);
    return () => window.clearTimeout(t);
  }, [aiCopied]);

  // The shop name only names the file's H1: a failed read falls back to «Pekárna» instead of blocking the page.
  const loading = connection.isPending || (bakery.isPending && !bakery.isError);
  const failed = connection.isError;
  const info = useMemo(
    () => (connection.data ? guideInfo(connection.data.installation, bakery.data?.values.shop_name, today) : null),
    [connection.data, bakery.data, today],
  );
  const ready = !loading && !failed && info !== null;
  const markdown = ready ? guideMarkdown(info.vars) : '';

  const copyAi = () => {
    copyText(markdown).then(
      () => {
        setAiCopied(true);
        toast.show({ message: 'Průvodce je zkopírovaný. Vložte ho do AI a zeptejte se, s čím potřebujete poradit.' });
      },
      () => toast.show({ message: 'Kopírování se nepovedlo. Použijte Stáhnout .md a soubor nahrajte do AI.' }),
    );
  };
  const download = () => {
    if (!info) return;
    const name = markdownFileName(info.vars);
    try {
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.show({ message: `Soubor ${name} se stahuje.` });
    } catch {
      toast.show({ message: 'Soubor se nepodařilo připravit. Zkuste to znovu.' });
    }
  };

  return (
    <div className={styles.page}>
      <PageHeader
        title="Průvodce nastavením"
        lead="Od instalace po první objednávku zákazníka. Projděte kroky odshora dolů, nebo skočte na to, co právě potřebujete."
        actions={
          <div className={styles.actions}>
            <Button
              variant="secondary"
              icon={aiCopied ? 'check' : 'content_copy'}
              disabled={!ready}
              title="Zkopíruje celý průvodce jako text. Vložte ho do ChatGPT, Claude nebo jiné AI a ona vám s nastavením poradí."
              onClick={copyAi}
            >
              {aiCopied ? 'Zkopírováno' : 'Kopírovat pro AI'}
            </Button>
            <Button variant="secondary" icon="download" disabled={!ready} title="Stáhne průvodce jako soubor Markdown pro AI." onClick={download}>
              Stáhnout .md
            </Button>
          </div>
        }
      />
      <Toc sections={SECTIONS} enabled={ready} dimmed={failed} />
      <div className={styles.layout}>
        <div className={styles.main}>
          {loading ? (
            <div className={styles.main} role="status" aria-busy="true">
              <span className="visually-hidden">Načítáme průvodce…</span>
              {[120, 220, 220, 220].map((h, i) => (
                <div key={i} className={wc.card}>
                  <Skeleton width="40%" height={20} />
                  <Skeleton height={h} />
                </div>
              ))}
            </div>
          ) : failed || !info ? (
            <div className={wc.loadError}>
              <Alert title="Údaje instalace se nenačetly">Průvodce potřebuje adresy této instalace. Zkuste to znovu.</Alert>
              <Button variant="secondary" icon="refresh" loading={connection.isFetching} onClick={() => void connection.refetch()}>
                Zkusit znovu
              </Button>
            </div>
          ) : (
            <Guide info={info} />
          )}
        </div>
        <aside className={styles.aside} aria-label="Obsah průvodce">
          <TocList sections={SECTIONS} enabled={ready} dimmed={failed} />
        </aside>
      </div>
    </div>
  );
}

function Guide({ info }: { info: NonNullable<ReturnType<typeof guideInfo>> }) {
  const { vars } = info;
  return (
    <>
      {!info.systemKnown ? (
        <Alert tone="warning" title="Adresu této instalace neznáme">
          <p>
            V textech je proto místo ní <code className={styles.missing}>{MISSING}</code>. Systém ji bere z řádku ADMIN_URL v souboru api/.env, který zapisuje instalátor. Napište správci
            serveru, ať ji doplní. Kopírovat a stahovat můžete i tak.
          </p>
        </Alert>
      ) : !info.webKnown ? (
        <Alert tone="info" title="Adresa webu zatím není vyplněná">
          <p>V průvodci použijeme adresu systému. Doplníte ji v Napojení na web.</p>
          <div className={wc.bannerAction}>
            <ButtonLink to="/napojeni-na-web?zalozka=klice" variant="secondary" icon="link">
              Doplnit adresu webu
            </ButtonLink>
          </div>
        </Alert>
      ) : null}

      <section className={wc.card} aria-labelledby="adresy-title">
        <h2 id="adresy-title" className="t-section-title">
          Adresy této instalace
        </h2>
        <p className="t-small t-secondary">
          Texty obsahují adresy vaší pekárny: web <Value v={vars.BASE_URL} />, systém <Value v={vars.API_URL} />. AI tak nemusí nic hádat.
        </p>
        <dl className={styles.addresses}>
          {[
            { label: 'Web pro zákazníky', value: vars.BASE_URL },
            { label: 'Administrace', value: vars.ADMIN_URL },
            { label: 'API', value: `${vars.API_URL}/api/v1` },
            { label: 'Dílna (pro pekaře)', value: `${vars.API_URL}/dilna/` },
          ].map((row) => (
            <div key={row.label} className={styles.addressRow}>
              <dt className="t-body t-muted">{row.label}</dt>
              <dd>
                <Value v={row.value} />
              </dd>
              <dd className={styles.addressCopy}>
                <CopyButton text={row.value.includes(MISSING) ? null : row.value} what={row.label} />
              </dd>
            </div>
          ))}
        </dl>
        <details className={wc.explainer}>
          <summary>K čemu je text pro AI?</summary>
          <p className="t-small t-secondary">
            Text pro AI je stejný průvodce bez ozdob: nadpisy, kroky, adresy a ukázky kódu. Zkopírujte ho do AI a napište třeba: „Pomoz mi napojit tento systém na můj web na WordPressu.“ Do textu
            se nikdy nedostane vaše heslo ani tajný klíč webu.
          </p>
        </details>
      </section>

      {SECTIONS.map((section, i) => (
        <SectionCard key={section.id} section={section} n={i + 1} vars={vars} />
      ))}
    </>
  );
}

function SectionCard({ section, n, vars }: { section: Section; n: number; vars: GuideVars }) {
  return (
    <section id={section.id} tabIndex={-1} className={`${wc.card} ${styles.section}`} aria-labelledby={`${section.id}-title`}>
      <div className={wc.stepHead}>
        <span className={wc.stepNo} aria-hidden="true">
          {n}
        </span>
        <div>
          <h2 id={`${section.id}-title`} className="t-section-title">
            {section.title}
          </h2>
          <p className="t-small t-muted">{section.lead}</p>
        </div>
      </div>
      <div className={wc.stepBody}>
        {section.blocks.map((b, i) => (
          <BlockView key={i} block={b} vars={vars} />
        ))}
        {section.links.length ? (
          <div className={styles.links}>
            {section.links.map((l) => (
              <ButtonLink key={l.to} to={l.to} variant="text" icon={l.icon}>
                {l.label}
              </ButtonLink>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function BlockView({ block, vars }: { block: Block; vars: GuideVars }) {
  const heading = 'heading' in block && block.heading ? <h3 className="t-body-strong">{block.heading}</h3> : null;
  switch (block.kind) {
    case 'steps':
    case 'list': {
      const List = block.kind === 'steps' ? 'ol' : 'ul';
      return (
        <div className={styles.block}>
          {heading}
          <List className={`${wc.list} t-body t-secondary`}>
            {block.items.map((item, i) => (
              <li key={i}>
                <Text text={item} vars={vars} />
              </li>
            ))}
          </List>
        </div>
      );
    }
    case 'text':
      return (
        <div className={styles.block}>
          {heading}
          <p className="t-body t-secondary">
            <Text text={block.text} vars={vars} />
          </p>
        </div>
      );
    case 'note':
      return (
        <p className={wc.note}>
          <Icon name="info" size={16} />
          <span>
            <Text text={block.text} vars={vars} />
          </span>
        </p>
      );
    case 'code':
      return <CodeBlock label={block.label} code={block.code(vars)} />;
    case 'faq':
      return (
        <dl className={styles.faq}>
          {block.items.map((f) => (
            <div key={f.q}>
              <dt className="t-body-strong">{f.q}</dt>
              <dd className="t-body t-secondary">
                <Text text={f.a} vars={vars} />
              </dd>
            </div>
          ))}
        </dl>
      );
    case 'connection':
      return (
        <div className={styles.linkPanel}>
          <div>
            <p className="t-body-strong">Nahrání webu, adresy, klíče a ukázky kódu</p>
            <p className="t-body t-secondary">Všechno je v jedné stránce: Napojení na web. Najdete tam kroky, kontrolu spojení i hotové odkazy a kód ke zkopírování.</p>
          </div>
          <ButtonLink to="/napojeni-na-web" variant="secondary" icon="link">
            Otevřít Napojení na web
          </ButtonLink>
        </div>
      );
  }
}

/** Copy text with `code`, **bold** and {{VARS}}; an unknown address shows as a warning placeholder (PG07). */
function Text({ text, vars }: { text: string; vars: GuideVars }) {
  return (
    <>
      {fill(text, vars)
        .split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
        .map((part, i) =>
          part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
            <Value key={i} v={part.slice(1, -1)} />
          ) : part.startsWith('**') ? (
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            <Fragment key={i}>{part}</Fragment>
          ),
        )}
    </>
  );
}

function Value({ v }: { v: string }) {
  return <code className={v.includes(MISSING) ? styles.missing : styles.value}>{v}</code>;
}

/** NS18 code block that never wraps; over {@link COLLAPSE_LINES} lines it starts collapsed (PG05). Copy = the full code. */
export function CodeBlock({ label, code }: { label: string; code: string }) {
  const lines = code.split('\n');
  const long = lines.length > COLLAPSE_LINES;
  const [open, setOpen] = useState(false);
  const shown = long && !open ? lines.slice(0, COLLAPSE_LINES).join('\n') : code;
  return (
    <figure className={`${wc.code} ${styles.code}`}>
      <figcaption className={wc.codeHead}>
        <span className="t-small t-secondary">{label}</span>
        <CopyButton text={code.includes(MISSING) ? null : code} what={label} />
      </figcaption>
      <pre aria-label={label}>
        <code>
          {shown.split(MISSING).map((part, i) => (
            <Fragment key={i}>
              {i > 0 ? <span className={styles.missingInCode}>{MISSING}</span> : null}
              {part}
            </Fragment>
          ))}
        </code>
      </pre>
      {long ? (
        <div className={styles.codeMore}>
          <Button variant="text" icon={open ? 'keyboard_arrow_up' : 'keyboard_arrow_down'} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Sbalit kód' : `Zobrazit celý kód (${lines.length} řádků)`}
          </Button>
        </div>
      ) : null}
    </figure>
  );
}

/** The section being read: the last one whose top passed 35 % of the viewport (the last one at the page end). */
export function activeSectionAt(tops: number[], viewport: number, atEnd: boolean): number {
  if (atEnd) return tops.length - 1;
  let active = 0;
  tops.forEach((top, i) => {
    if (top <= viewport * 0.35) active = i;
  });
  return active;
}

function useActiveSection(ids: string[], enabled: boolean): string | null {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const tops = ids.map((id) => document.getElementById(id)?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY);
      const doc = document.documentElement;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 2;
      setActive(ids[activeSectionAt(tops, window.innerHeight, atEnd)] ?? null);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [ids, enabled]);
  return enabled ? (active ?? ids[0] ?? null) : null;
}

const IDS = SECTIONS.map((s) => s.id);

function goTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

/** Desktop: right-hand sticky card «Obsah průvodce» (Bragi: same side as WN «Obsah návodu»). */
function TocList({ sections, enabled, dimmed, onPick, bare = false }: { sections: Section[]; enabled: boolean; dimmed: boolean; onPick?: () => void; bare?: boolean }) {
  const active = useActiveSection(IDS, enabled);
  return (
    <nav className={`${bare ? '' : wc.card} ${styles.toc} ${dimmed ? styles.tocDimmed : ''}`} aria-label="Obsah průvodce">
      {bare ? null : <h2 className="t-body-strong">Obsah průvodce</h2>}
      <ol>
        {sections.map((s, i) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              aria-current={active === s.id ? 'location' : undefined}
              className={active === s.id ? styles.tocActive : undefined}
              onClick={(e) => {
                e.preventDefault();
                onPick?.();
                if (enabled) {
                  goTo(s.id);
                  window.history.replaceState(window.history.state, '', `#${s.id}`);
                }
              }}
            >
              {i + 1}. {s.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Mobile (PGM02/03): sticky bar «Obsah: N Název» that opens the list as a bottom sheet. */
function Toc({ sections, enabled, dimmed }: { sections: Section[]; enabled: boolean; dimmed: boolean }) {
  const active = useActiveSection(IDS, enabled);
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal?.();
    if (!open && el.open) el.close?.();
  }, [open]);
  // A tap on the scrim lands on the <dialog> itself (Esc and «Zavřít» cover the keyboard).
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onScrim = (e: MouseEvent) => {
      if (e.target === el) setOpen(false);
    };
    el.addEventListener('click', onScrim);
    return () => el.removeEventListener('click', onScrim);
  }, []);
  const index = Math.max(0, sections.findIndex((s) => s.id === active));
  return (
    <div className={styles.mobileToc}>
      <button type="button" className={styles.mobileTocBar} aria-haspopup="dialog" disabled={dimmed} onClick={() => setOpen(true)}>
        <Icon name="menu_book" />
        <span>
          Obsah: {index + 1} {sections[index]?.title}
        </span>
        <Icon name="keyboard_arrow_down" />
      </button>
      <dialog
        ref={ref}
        className={styles.sheet}
        aria-label="Obsah průvodce"
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
      >
        {open ? (
          <div className={styles.sheetInner}>
            <div className={styles.sheetHead}>
              <span className="t-section-title">Obsah průvodce</span>
              <button type="button" className={styles.sheetClose} aria-label="Zavřít" onClick={() => setOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <TocList sections={sections} enabled={enabled} dimmed={dimmed} onPick={() => setOpen(false)} bare />
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
