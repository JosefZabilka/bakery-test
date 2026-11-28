import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDays, useHome, useSettings } from '../api/queries';
import { useAddToCart } from '../cart/useAddToCart';
import { CartChanges } from '../components/CartChanges';
import { CatalogCard } from '../components/CatalogCard';
import { CategoryTiles } from '../components/CategoryTiles';
import type { DeliveryRules, Settings, Shop } from '../api/types';
import { bandFacts, deliveryState, type DeliveryState } from '../delivery/model';
import { addDays } from '../lib/announcement';
import { dayAcc, onDay } from '../lib/czechDays';
import { formatCzk, formatTime } from '../lib/format';
import { kinds } from '../lib/categoryCopy';
import { MAPS_URL } from '../lib/paths';
import { hoursCompact, hoursRows, statusBadge } from '../lib/shopStatus';
import { usePageMeta } from '../lib/usePageMeta';
import { bakeryLd } from '../seo/jsonLd';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Picture } from '../ui/Picture';
import styles from './HomePage.module.css';

const IN_STORE_FALLBACK = ['Káva s sebou', 'Mouka z mlýna Herbia na váhu', 'Kvásek na domácí pečení zdarma', 'Platba kartou i hotově'];
/** W-M01 / W-D01 Domů. */
export function HomePage() {
  const home = useHome();
  const settings = useSettings();
  usePageMeta('Pekárna U Lípy – kváskový chléb a pečivo v Žabovřeskách', {
    absoluteTitle: true,
    description: 'Rodinná pekárna v Brně-Žabovřeskách od roku 1998. Kváskový chléb, rohlíky a koláče z naší pece. Zarezervujte si pečivo na zítřek a vyzvedněte ho v prodejně.',
    jsonLd: (origin) => (settings.data ? [bakeryLd(settings.data, origin)] : []),
  });
  const days = useDays();
  const add = useAddToCart();

  const data = home.data;
  const shop = data?.shop ?? settings.data?.shop;
  const hours = settings.data?.openingHours ?? [];
  const today = settings.data?.now.slice(0, 10);
  const badge = data && today ? statusBadge(data.status, today) : null;
  const offerDay = data ? days.data?.days.find((d) => d.date === data.date) : undefined;
  const cutoff = formatTime(offerDay?.orderDeadline.slice(11, 16) ?? settings.data?.ordering.cutoffTime ?? '18:00');
  const isTomorrow = data && today ? data.date === addDays(today, 1) : true;
  const featured = (data?.featured ?? []).slice(0, 4);
  const offerCount = data?.categories.reduce((n, c) => n + c.productCount, 0) ?? 0;
  const large = settings.data?.selfCancel;
  // Phase 6: delivery wording only while delivery is on (06); off in admin = the phase 2 pickup band.
  const delivery = settings.data?.delivery ?? null;
  const bandState = deliveryState(delivery, 0);

  return (
    <div className={styles.page}>
      <section className={styles.hero} id="hero" aria-labelledby="hero-title">
        <HeroMedia />
        <div className={styles.heroInner}>
          <div className={styles.heroText}>
            <p className={`t-overline ${styles.wheat}`}>Pekárna v Žabovřeskách od roku 1998</p>
            <h1 id="hero-title" className={styles.heroTitle}>
              Chléb, rohlíky a koláče <br className={styles.desktopBreak} />z naší pece
            </h1>
            <p className={styles.heroLead}>Každé ráno od 4:30 pečeme kváskový chléb, rohlíky a koláče a prodáváme je čerstvé v naší prodejně v Žabovřeskách.</p>
            <div className={styles.heroButtons}>
              <ButtonLink to="#co" fullWidth="mobile">
                Co pečeme
              </ButtonLink>
              <ButtonLink to="/o-nas" variant="secondary" fullWidth="mobile">
                O pekárně
              </ButtonLink>
            </div>
          </div>
          <div className={styles.address}>
            <p className={styles.addressRow}>
              <Icon name="storefront" size={20} />
              {shop ? `${shop.address}, Brno-Žabovřesky` : 'Lipová 12, Brno-Žabovřesky'}
            </p>
            <p className={styles.addressRow}>
              <Icon name="schedule" size={20} />
              {hours.length ? (
                <>
                  <span className="only-mobile">{hoursCompact(hours, false)}</span>
                  <span className="only-desktop">{hoursCompact(hours, true)}</span>
                </>
              ) : (
                <span>{'\u00a0'}</span>
              )}
              {badge ? <Badge type={badge.type}>{badge.label}</Badge> : null}
            </p>
            <a href="#kde" className={styles.wheatLink}>
              Jak k nám trefit <Icon name="chevron_right" size={20} />
            </a>
          </div>
        </div>
      </section>

      <section id="co" className={styles.section} aria-labelledby="co-title">
        <div className={styles.head}>
          <p className={`t-overline ${styles.crust}`}>Z naší pece</p>
          <h2 id="co-title" className={styles.h2}>
            Co pečeme
          </h2>
          <p className={styles.headText}>Chléb z vlastního kvasu, běžné pečivo i sladké. Všechno pečeme sami, bez mražených polotovarů.</p>
        </div>
        <CategoryTiles categories={data?.categories} />
        {home.isError && !data ? (
          <Alert type="error" title="Kategorie se nepodařilo načíst">
            Zkuste stránku načíst znovu, nebo rovnou otevřete <Link to="/nabidka">Nabídku</Link>.
          </Alert>
        ) : null}
        <div className={styles.inStore}>
          <p className="t-overline">V prodejně také</p>
          <ul className={styles.inStoreList}>
            {(data?.inStoreAlso.length ? data.inStoreAlso : IN_STORE_FALLBACK).map((item) => (
              <li key={item}>
                <Icon name="check" size={20} />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="zitra-title">
        <div className={styles.headRow}>
          <div className={styles.head}>
            <p className={`t-overline ${styles.crust}`}>Když nechcete, aby vám došel</p>
            <h2 id="zitra-title" className={styles.h2}>
              {isTomorrow || !data ? 'Rezervace na zítřek' : `Rezervace na ${dayAcc(data.date)}`}
            </h2>
            <p className={styles.headText}>
              {`Vyberte do ${cutoff}, ${isTomorrow || !data ? 'zítra' : onDay(data.date)} si pečivo vyzvedněte v prodejně a zaplaťte na místě. Online nic neplatíte.`}
            </p>
          </div>
          <Link to="/nabidka" className={styles.crustLink}>
            Celá nabídka{offerCount > 0 ? <span className="only-desktop">{` (${kinds(offerCount)})`}</span> : null} <Icon name="chevron_right" size={20} />
          </Link>
        </div>
        {add.changes ? <CartChanges date={add.changes.date} lines={add.changes.lines} /> : null}
        {add.error ? <Alert type="error" title={add.error} /> : null}
        {home.isPending ? (
          <div className={styles.cards} aria-busy="true" aria-label="Načítáme nabídku">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={styles.skeleton} aria-hidden="true">
                <span className={styles.skeletonPhoto} />
                <span className={styles.skeletonLine} style={{ width: '76%' }} />
                <span className={styles.skeletonLine} style={{ width: '45%' }} />
              </div>
            ))}
          </div>
        ) : data && data.bookable && featured.length > 0 ? (
          <div className={styles.cards}>
            {featured.map((p) => (
              <CatalogCard key={p.id} product={p} date={data.date} add={add} />
            ))}
          </div>
        ) : null}
      </section>

      {delivery && bandState !== 'hidden' ? (
        <DeliveryBand rules={delivery} state={bandState} shop={shop} hours={hours} />
      ) : (
      <section id="velke" className={styles.band} aria-labelledby="velke-title">
        <div className={styles.bandText}>
          <p className={`t-overline ${styles.wheat}`}>Oslavy, porady, školy</p>
          <h2 id="velke-title" className={styles.bandTitle}>
            Velké objednávky napečeme
          </h2>
          <p className={styles.bandLead}>
            Napečeme na firemní snídani i na oslavu.{' '}
            <span className="only-desktop">Objednávku rozdělíme do várek, aby bylo všechno čerstvé ve stejnou chvíli. </span>
            Vyzvednete si ji v prodejně, rozvoz připravujeme.
          </p>
          <BandButtons phone={shop?.phone} phoneHref={shop?.phoneHref} className="only-desktop" />
        </div>
        <dl className={styles.facts}>
          {large ? (
            <div>
              <dt>Velká objednávka</dt>
              <dd>{`od ${large.largeOrder.minQty} ks nebo ${formatCzk(large.largeOrder.minTotalCzk)}`}</dd>
            </div>
          ) : null}
          <div>
            <dt>Objednat</dt>
            <dd>{large ? `nejpozději ${large.largeRule.daysBefore === 1 ? '1 den' : `${large.largeRule.daysBefore} dny`} předem do ${formatTime(large.largeRule.time)}` : 'pár dní předem'}</dd>
          </div>
          <div>
            <dt>Vyzvednutí</dt>
            <dd>v prodejně, ve zvoleném čase</dd>
          </div>
          <div>
            <dt>Platba</dt>
            <dd>na místě, kartou i hotově</dd>
          </div>
          <div>
            <dt>Potvrzení</dt>
            <dd>e-mailem hned po odeslání</dd>
          </div>
          <div>
            <dt>Doručení</dt>
            <dd>připravujeme</dd>
          </div>
        </dl>
        <BandButtons phone={shop?.phone} phoneHref={shop?.phoneHref} className="only-mobile" />
      </section>
      )}

      <section id="kde" className={styles.where} aria-labelledby="kde-title">
        <Picture name="shopfront" widths={[640, 1280]} sizes="(min-width: 1024px) 620px, 100vw" alt="Výloha pekárny U Lípy na Lipové ulici" width={620} height={413} className={styles.wherePhoto} />
        <div className={styles.whereText}>
          <div className={styles.head}>
            <p className={`t-overline ${styles.crust}`}>Kde nás najdete</p>
            <h2 id="kde-title" className={styles.h2}>
              Lipová 12, <span className="only-desktop">Brno-</span>Žabovřesky
            </h2>
          </div>
          <p className={styles.headText}>Tramvají 1 na zastávku Burianovo náměstí, pak 3 minuty pěšky. Před pekárnou můžete na 15 minut zastavit.</p>
          <dl className={styles.hours}>
            {hoursRows(hours).map((r) => (
              <div key={r.days}>
                <dt>{r.days}</dt>
                <dd>{r.time}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.whereButtons}>
            <ButtonLink to={MAPS_URL} variant="secondary" icon="location_on" fullWidth="mobile" target="_blank" rel="noopener noreferrer">
              Navigovat
            </ButtonLink>
            {shop ? (
              <ButtonLink to={shop.phoneHref} variant="ghost" icon="call" fullWidth="mobile">
                {shop.phone}
              </ButtonLink>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * «Velké objednávky dovezeme» (W-M01 / W-D01) bound to GET /public/settings `delivery`; paused (W-M53 /
 * W-D20) adds the badge, the owner's message and «Znovu vozíme»; «Do odvolání» drops that row.
 */
function DeliveryBand({ rules, state, shop, hours }: { rules: DeliveryRules; state: Exclude<DeliveryState, 'hidden'>; shop: Shop | undefined; hours: Settings['openingHours'] }) {
  const off = state === 'paused' || state === 'off';
  const pickup = `${shop?.address ?? 'Lipová 12'}${hours.length ? `, ${hoursCompact(hours, false).split(' · ').join(', ')}` : ''}`;
  const facts = bandFacts(state, rules, pickup);
  const button = (className: string) => (
    <div className={`${styles.bandButtons} ${className}`}>
      <ButtonLink to="/nabidka" variant="secondary">
        {off ? 'Objednat k vyzvednutí' : 'Objednat s doručením'}
      </ButtonLink>
    </div>
  );
  return (
    <section id="velke" className={styles.band} aria-labelledby="velke-title">
      <div className={styles.bandText}>
        <p className={`t-overline ${styles.wheat}`}>Oslavy, porady, školy</p>
        {off ? (
          <p className={styles.bandBadge}>
            <Badge type="warn">Doručení dočasně nedostupné</Badge>
          </p>
        ) : null}
        <h2 id="velke-title" className={styles.bandTitle}>
          Velké objednávky dovezeme
        </h2>
        <p className={styles.bandLead}>
          {off ? (
            (rules.paused.message ?? 'Doručení je teď dočasně nedostupné. Objednávku si můžete vyzvednout v prodejně.')
          ) : (
            <>
              Napečeme na firemní snídani i na svatbu<span className="only-mobile"> a přivezeme až k vám.</span>
              <span className="only-desktop">. Objednávku rozdělíme do várek, aby bylo všechno čerstvé ve stejnou chvíli.</span>
            </>
          )}
        </p>
        {button('only-desktop')}
      </div>
      <dl className={styles.facts}>
        {facts.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      {button('only-mobile')}
    </section>
  );
}

function BandButtons({ phone, phoneHref, className }: { phone?: string; phoneHref?: string; className: string }) {
  return (
    <div className={`${styles.bandButtons} ${className}`}>
      <ButtonLink to="/nabidka" variant="secondary">
        Vybrat pečivo
      </ButtonLink>
      {phone && phoneHref ? (
        <a href={phoneHref} className={styles.wheatLink}>
          <Icon name="call" size={20} /> Poradíme na {phone}
        </a>
      ) : null}
    </div>
  );
}

/**
 * Hero: the poster photo is the LCP image; the muted loop fades in over it once it plays.
 * No video with prefers-reduced-motion or Save-Data, or when it fails (poster stays).
 */
function HeroMedia() {
  const [playing, setPlaying] = useState(false);
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const update = () => setAllowed(!saveData && !(reduce?.matches ?? false));
    update();
    reduce?.addEventListener?.('change', update);
    return () => reduce?.removeEventListener?.('change', update);
  }, []);
  return (
    <div className={styles.heroMedia} aria-hidden="true">
      <Picture name="hero" widths={[640, 1280]} sizes="100vw" alt="" width={1280} height={857} priority className={styles.heroImg} />
      {allowed ? (
        <video className={`${styles.heroVideo} ${playing ? styles.playing : ''}`} src="/img/hero-loop.mp4" muted autoPlay loop playsInline preload="auto" onPlaying={() => setPlaying(true)} onError={() => setPlaying(false)} />
      ) : null}
      <span className={styles.scrim} />
    </div>
  );
}
