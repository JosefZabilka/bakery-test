import { useDays, useSettings } from '../api/queries';
import { addDays } from '../lib/announcement';
import { dayAcc } from '../lib/czechDays';
import { formatTime } from '../lib/format';
import { offerDays } from './OfferPage';
import { usePageMeta } from '../lib/usePageMeta';
import { bakeryLd, breadcrumbLd } from '../seo/jsonLd';
import { ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Picture } from '../ui/Picture';
import styles from './AboutPage.module.css';

const FACTS = [
  ['1998', 'rok, kdy jsme otevřeli'],
  ['18 hodin', 'zraje kvasové těsto'],
  ['300 bochníků', 'upečeme každé ráno'],
  ['Herbia, Mohelnice', 'mlýn, ze kterého bereme mouku'],
];
const DAY = [
  ['4:30', 'Zatápíme v peci a vážíme těsto, které zrálo přes noc.'],
  ['5:00', 'Do pece jdou první chleby, pak rohlíky a bagety.'],
  ['7:00', 'Otevíráme. Rezervace máme nachystané v papírových taškách.'],
  ['18:00', 'Uzávěrka objednávek na zítřek. Podle nich mícháme těsto.'],
  ['20:00', 'Zakládáme kvas na další den.'],
];
/** Team cards (copy T-1162, photos and alt texts T-1164: Pixabay stand-ins, 4:5 crops in /img/tym-<id>-<w>). */
const TEAM = [
  { id: 'ondrej', name: 'Ondřej', role: 'Pekař, ranní směna', line: 'Zatápí v\u00a0peci od\u00a04:30 a\u00a0ví, kdy je chleba přesně hotový.', alt: 'Pekař v\u00a0bílém tričku drží v\u00a0ruce bochník kváskového chleba, kolem se práší mouka.' },
  { id: 'marta', name: 'Marta', role: 'Pekařka, ranní směna', line: 'Od\u00a04:30 válí těsto na koláče, rohlíky a\u00a0vánočky.', alt: 'Pekařka v\u00a0zástěře stojí u\u00a0stolu posypaného moukou, před ní leží vypracované těsto.' },
  { id: 'lenka', name: 'Lenka', role: 'Prodejna a\u00a0objednávky', line: 'Poradí s\u00a0výběrem a\u00a0připraví rezervované pečivo k\u00a0vyzvednutí.', alt: 'Police v\u00a0prodejně plné čerstvých bochníků chleba a\u00a0pečiva.' },
  { id: 'pavel', name: 'Pavel', role: 'Majitel, kvas a\u00a0recepty', line: 'Stará se o\u00a0kvas, který v\u00a0pekárně žije od\u00a0prvního dne.', alt: 'Kynoucí kváskový chléb v\u00a0ošatce na dřevěném stole.' },
];

/** «Objednávky na sobotu 28. 11. přijímáme do dnešních 18:00.» from the same calendar as the Nabídka. */
export function deadlineSentence(days: ReturnType<typeof offerDays>, today: string): string | null {
  const next = days.find((d) => d.bookable && !d.soldOut);
  if (!next) return null;
  const deadlineDate = next.orderDeadline.slice(0, 10);
  const time = formatTime(next.orderDeadline.slice(11, 16));
  const when = deadlineDate === today ? `do dnešních ${time}` : deadlineDate === addDays(today, 1) ? `do zítřejších ${time}` : `do ${time} den předem`;
  return `Objednávky na ${dayAcc(next.date)} přijímáme ${when}.`;
}

/** W-M02 / W-D02 O nás: static copy; only the CTA deadline line comes from the calendar. */
export function AboutPage() {
  const days = useDays();
  const settings = useSettings();
  usePageMeta('O nás – rodinná pekárna od roku 1998', {
    description: 'Pečeme v Brně-Žabovřeskách od roku 1998. Poznejte rodinnou pekárnu, náš kvas a lidi, kteří vám každé ráno pečou chléb.',
    ogTitle: 'Rodinná pekárna od roku 1998',
    ogDescription: 'Pečeme v Žabovřeskách od roku 1998. Podívejte se, kdo vám peče chléb a jak to u nás ráno vypadá.',
    image: { src: '/img/og-o-nas.jpg', width: 1200, height: 630, alt: 'Pekárna U Lípy: bagety s křupavou kůrkou na lněné utěrce' },
    type: 'article',
    jsonLd: (origin) => (settings.data ? [bakeryLd(settings.data, origin), breadcrumbLd([{ name: 'Domů', path: '/' }, { name: 'O nás', path: '/o-nas' }], origin)] : []),
  });
  const today = settings.data?.now.slice(0, 10);
  const sentence = days.data && today ? deadlineSentence(offerDays(days.data.days), today) : null;
  const cancelTime = settings.data ? formatTime(settings.data.selfCancel.rule.time) : '18:00';

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <p className={`t-overline ${styles.crust}`}>O nás</p>
        <h1 className={styles.title}>
          Pečeme v Žabovřeskách <br className={styles.desktopBreak} />
          od roku 1998
        </h1>
        <p className={styles.lead}>Rodinná pekárna, šest pekařů a jedna kamenná pec. Kvas krmíme dvakrát denně, mouku bereme z mlýna Herbia v Mohelnici a co se neprodá, dáváme potravinové bance.</p>
      </header>

      <section className={styles.intro} aria-label="Náš příběh">
        <p className={styles.introLead}>Pekárnu U Lípy otevřel Pavlův táta v bývalém řeznictví na Lipové ulici. Pečeme pořád na stejném místě a pořád z kvasu, který založil.</p>
        <p className={styles.body}>Nepoužíváme zlepšující přípravky ani mražená těsta. Chléb kyne pomalu přes noc, proto vydrží čerstvý i tři dny. Pečeme jen tolik, kolik si objednáte, a k tomu menší zásobu do prodejny.</p>
      </section>

      <dl className={styles.facts}>
        {FACTS.map(([value, label]) => (
          <div key={value}>
            <dt className={styles.factValue}>{value}</dt>
            <dd className={styles.factLabel}>{label}</dd>
          </div>
        ))}
      </dl>

      <div className={styles.photos}>
        <Picture name="oven" widths={[640, 1280]} sizes="(min-width: 1024px) 60vw, 58vw" alt="Bagety s křupavou kůrkou naskládané na lněné utěrce" width={864} height={560} className={styles.photo} />
        <Picture name="flour" widths={[640, 1280]} sizes="(min-width: 1024px) 39vw, 38vw" alt="Dřevěná lžíce mouky mezi zrním, klasy pšenice a nakrájeným chlebem" width={552} height={560} className={styles.photo} />
      </div>

      <section className={styles.section} aria-labelledby="den-title">
        <div className={styles.head}>
          <p className={`t-overline ${styles.crust}`}>Jeden den v pekárně</p>
          <h2 id="den-title" className={styles.h2}>
            Od půl páté do večera
          </h2>
        </div>
        <ol className={styles.timeline}>
          {DAY.map(([time, text]) => (
            <li key={time}>
              <span className={styles.time}>{time}</span>
              <span className={styles.timeText}>{text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.team} aria-labelledby="tym-title">
        <div className={styles.head}>
          <p className={`t-overline ${styles.crust}`}>Kdo u nás peče</p>
          <h2 id="tym-title" className={styles.h2}>
            Čtyři lidé a jedna pec
          </h2>
          <p className={styles.teamIntro}>Ráno zatápí dva pekaři, přes den vás obslouží Lenka a{'\u00a0'}Pavel dohlíží na kvas. Takhle to u{'\u00a0'}nás chodí.</p>
        </div>
        <ul className={styles.teamGrid}>
          {TEAM.map((p) => (
            <li key={p.id} className={styles.card}>
              <Picture name={`tym-${p.id}`} widths={[400, 680]} sizes="(min-width: 1024px) 302px, (min-width: 600px) 50vw, 112px" alt={p.alt} width={680} height={850} className={styles.cardPhoto} />
              <div className={styles.cardText}>
                <h3 className={styles.name}>{p.name}</h3>
                <p className={styles.role}>{p.role}</p>
                <p className={styles.line}>{p.line}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.cta} aria-labelledby="cta-title">
        <Picture name="croissant" widths={[640, 960]} sizes="(min-width: 1024px) 560px, 100vw" alt="Hromada zlatavých máslových croissantů" width={560} height={400} className={styles.ctaPhoto} />
        <div className={styles.ctaText}>
          <p className={`t-overline ${styles.crust}`}>Rezervace na zítřek</p>
          <h2 id="cta-title" className={styles.h2}>
            Ochutnejte zítra ráno
          </h2>
          <p className={styles.body} aria-live="polite">
            {sentence ?? '\u00a0'}
          </p>
          <ul className={styles.perks}>
            <li>
              <Icon name="check" size={24} />
              Vyzvednete v prodejně na Lipové 12 od 7:00.
            </li>
            <li>
              <Icon name="check" size={24} />
              Platíte až na místě, kartou i hotově.
            </li>
            <li>
              <Icon name="check" size={24} />
              {`Rezervaci změníte do ${cancelTime} den předem.`}
            </li>
          </ul>
          <div className={styles.ctaButtons}>
            <ButtonLink to="/nabidka" fullWidth="mobile">
              Vybrat pečivo
            </ButtonLink>
            <ButtonLink to="/#co" variant="ghost" fullWidth="mobile">
              Co pečeme
            </ButtonLink>
          </div>
        </div>
      </section>
    </div>
  );
}
