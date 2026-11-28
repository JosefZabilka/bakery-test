import type { ReactNode } from 'react';
import { useSettings } from '../api/queries';
import { usePageMeta } from '../lib/usePageMeta';
import styles from './LegalPages.module.css';

type Section = { id?: string; heading: string; body: ReactNode };

function LegalPage({ overline, title, lead, sections }: { overline: string; title: string; lead: string; sections: Section[] }) {
  return (
    <article className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.overline}>{overline}</p>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lead}>{lead}</p>
        {/* Q13: the texts were never reviewed (T-932); visible until the owner/lawyer approves them. */}
        <p className={styles.draft}>Pracovní znění, čeká na právní kontrolu.</p>
      </header>
      <div className={styles.body}>
        {sections.map((s) => (
          <section key={s.heading} id={s.id} className={styles.section}>
            <h2 className={styles.h2}>{s.heading}</h2>
            <p>{s.body}</p>
          </section>
        ))}
      </div>
    </article>
  );
}

function useContact() {
  const shop = useSettings().data?.shop;
  const phone = shop ? <a href={shop.phoneHref}>{shop.phone}</a> : null;
  const mail = <a href="mailto:objednavky@pekarnaulipy.cz">objednavky@pekarnaulipy.cz</a>;
  return { shop, phone, mail };
}

/** W-M57 / W-D22 – adjusted to Phase 1 (no profile, no delivery; «Změna a zrušení» = Storno podmínky). */
export function TermsPage() {
  usePageMeta('Obchodní podmínky', { description: 'Jak funguje rezervace pečiva v Pekárně U Lípy: objednávka, platba při vyzvednutí, zrušení.' });
  const { shop, phone, mail } = useContact();
  return (
    <LegalPage
      overline="Obchodní podmínky"
      title="Jak u nás funguje rezervace"
      lead="Platí od 1. 12. 2026 pro rezervace na pekarnaulipy.cz. Krátce a srozumitelně, bez drobného písma."
      sections={[
        { heading: 'Rezervace', body: 'Rezervace na další den přijímáme do 18:00. Potvrzení s číslem rezervace vám přijde e-mailem.' },
        { heading: 'Platba', body: 'Platíte až při vyzvednutí, hotově nebo kartou. Na webu nic neplatíte.' },
        { heading: 'Vyzvednutí', body: 'Rezervované pečivo pro vás držíme do konce vybraného času vyzvednutí. Potom ho nabídneme ostatním zákazníkům.' },
        {
          id: 'zmena-a-zruseni',
          heading: 'Změna a zrušení',
          body: (
            <>
              Rezervaci zrušíte sami odkazem z e-mailu s potvrzením, přihlášení nepotřebujete. Běžnou rezervaci do 18:00 den před vyzvednutím, velkou (od 20 kusů nebo 1 500 Kč) do 18:00 dva dny předem. Přesnou lhůtu vždy uvidíte u objednávky a v e-mailu. Po lhůtě už pečivo chystáme: změnu nebo zrušení vyřešíte telefonem {phone}. Platíte až při vyzvednutí, takže zrušením o nic nepřijdete.
            </>
          ),
        },
        {
          heading: 'Prodávající',
          body: (
            <>
              Pekárna U Lípy, {shop?.address ?? 'Lipová 12'} · {mail}
              {phone ? <> · {phone}</> : null}
            </>
          ),
        },
      ]}
    />
  );
}

/** W-M58 / W-D23 – adjusted to Phase 1 (no delivery address). */
export function PrivacyPage() {
  usePageMeta('Ochrana osobních údajů', { description: 'Jaké údaje Pekárna U Lípy u rezervací sbírá, proč a jak dlouho je uchovává.' });
  const { mail } = useContact();
  return (
    <LegalPage
      overline="Ochrana osobních údajů"
      title="Jak zacházíme s vašimi údaji"
      lead="Chceme jen to, co potřebujeme, abychom vám rezervaci připravili a dali vědět, když se něco změní."
      sections={[
        { heading: 'Jaké údaje sbíráme', body: 'Jméno, e-mail a telefon, pokud ho vyplníte.' },
        { heading: 'Proč je potřebujeme', body: 'Abychom rezervaci připravili, potvrdili ji e-mailem a mohli vám zavolat, když něco dojde.' },
        { heading: 'Jak dlouho je máme', body: 'Údaje k rezervacím uchováváme 3 roky kvůli účetnictví. Potom je smažeme.' },
        { heading: 'Komu je předáváme', body: 'Nikomu je neprodáváme. E-maily s potvrzením posíláme přes poskytovatele e-mailové služby.' },
        { heading: 'Vaše práva', body: <>Můžete požádat o výpis, opravu nebo smazání svých údajů na {mail}.</> },
      ]}
    />
  );
}
