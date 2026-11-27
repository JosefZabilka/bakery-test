import { useState } from 'react';
import { formatDay } from './lib/format';
import { Alert } from './ui/Alert';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { CartBar } from './ui/CartBar';
import { Chip } from './ui/Chip';
import { DayTab } from './ui/DayTab';
import { Footer } from './ui/Footer';
import { Header } from './ui/Header';
import { Input, PasswordInput } from './ui/Input';
import { LineItem } from './ui/LineItem';
import { Logo, LogoMark } from './ui/Logo';
import { ProductCard } from './ui/ProductCard';
import { Stepper } from './ui/Stepper';
import { TimeSlot } from './ui/TimeSlot';
import { Toast } from './ui/Toast';
import styles from './KitPage.module.css';

type Theme = 'auto' | 'light' | 'dark';

function applyTheme(theme: Theme) {
  const el = document.documentElement;
  el.classList.remove('light', 'dark');
  if (theme !== 'auto') el.classList.add(theme);
}

/** Phase 0 preview of the web UI kit (Web – design system 12:8), light and dark. */
export function KitPage() {
  const [theme, setTheme] = useState<Theme>('auto');
  const [qty, setQty] = useState(2);
  const [chip, setChip] = useState('chleb');
  const [day, setDay] = useState('2026-11-28');
  const [slot, setSlot] = useState('09');
  const [toast, setToast] = useState(false);

  return (
    <>
      <Header
        announcement="Objednávky na zítřek přijímáme do 18:00."
        links={[{ href: '/', label: 'Nabídka', current: true }]}
        cartCount={qty}
        cartHref="#kosik"
        phone="+420 601 234 567"
      />
      <main className={styles.main}>
        <h1 className="t-h1-s">Design kit webu</h1>
        <fieldset className={styles.row}>
          <legend className="t-label">Barevný režim</legend>
          {(['auto', 'light', 'dark'] as const).map((t) => (
            <Chip key={t} selected={theme === t} onClick={() => { setTheme(t); applyTheme(t); }}>
              {t === 'auto' ? 'Podle systému' : t === 'light' ? 'Světlý' : 'Tmavý'}
            </Chip>
          ))}
        </fieldset>

        <section className={styles.section} aria-labelledby="k-logo">
          <h2 id="k-logo" className="t-h2-s">Logo</h2>
          <div className={styles.row}>
            <Logo />
            <LogoMark size={40} label="Pekárna U Lípy" />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="k-btn">
          <h2 id="k-btn" className="t-h2-s">Tlačítka</h2>
          <div className={styles.row}>
            <Button icon="add">Přidat do košíku</Button>
            <Button variant="secondary">Zpět</Button>
            <Button variant="ghost">Zobrazit vše</Button>
            <Button loading>Odesíláme</Button>
            <Button disabled>Nedostupné</Button>
            <Button size="M" variant="secondary" icon="add">Přidat</Button>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="k-form">
          <h2 id="k-form" className="t-h2-s">Formulář</h2>
          <div className={styles.grid}>
            <Input label="Jméno a příjmení" autoComplete="name" placeholder="Jana Nováková" />
            <Input label="Telefon" type="tel" defaultValue="777 123 456" helper="Pošleme vám e-mail, až bude pečivo připravené." />
            <Input label="E-mail" type="email" defaultValue="jana@" error="Zadejte e-mail ve tvaru jmeno@domena.cz." />
            <Input label="Poznámka" disabled defaultValue="Nelze upravit" />
            <PasswordInput label="Heslo" autoComplete="new-password" helper="Aspoň 8 znaků, písmeno a číslice." />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="k-status">
          <h2 id="k-status" className="t-h2-s">Stavy</h2>
          <div className={styles.row}>
            <Badge type="ok">Zbývá 12 ks</Badge>
            <Badge type="wheat">Poslední 3 ks</Badge>
            <Badge type="warn">Vyprodáno</Badge>
            <Badge type="neutral">Jen v pátek</Badge>
            <Badge type="dark">Video</Badge>
          </div>
          <div className={styles.stack}>
            <Alert type="info" title="Objednávky na zítřek do 18:00">Potom už pečeme podle seznamu.</Alert>
            <Alert type="warning" title="Vánočku pečeme v pátek a v sobotu" />
            <Alert type="error" title="Rezervaci se nepodařilo odeslat">Zkuste to prosím znovu.</Alert>
            <Alert type="success" title="Rezervace odeslána" />
          </div>
          <Button variant="secondary" onClick={() => setToast(true)}>Ukázat toast</Button>
        </section>

        <section className={styles.section} aria-labelledby="k-offer">
          <h2 id="k-offer" className="t-h2-s">Nabídka</h2>
          <div className={styles.row} role="tablist" aria-label="Den vyzvednutí">
            {['2026-11-27', '2026-11-28', '2026-12-01'].map((d, i) => (
              <DayTab key={d} weekday={formatDay(d).split(' ')[0] ?? ''} date={formatDay(d).split(' ').slice(1).join(' ')} selected={day === d} disabled={i === 0} note={i === 0 ? 'zavřeno' : undefined} onClick={() => setDay(d)} />
            ))}
          </div>
          <div className={styles.row}>
            {[['chleb', 'Chléb'], ['pecivo', 'Pečivo'], ['sladke', 'Sladké'], ['vanocka', 'Vánočka']].map(([v, l]) => (
              <Chip key={v} selected={chip === v} onClick={() => setChip(v ?? '')}>{l ?? ''}</Chip>
            ))}
          </div>
          <div className={styles.cards}>
            <ProductCard name="Kváskový chléb" note="1 000 g · žitno-pšeničný" priceCzk={89} remaining={12} inCart={0} onAdd={() => setQty(1)} onChangeQty={setQty} />
            <ProductCard name="Máslový croissant" note="70 g" priceCzk={35} remaining={3} inCart={qty} onAdd={() => setQty(1)} onChangeQty={setQty} />
            <ProductCard name="Vánočka s rozinkami" note="500 g" priceCzk={129} remaining={0} inCart={0} onAdd={() => undefined} onChangeQty={() => undefined} />
            <ProductCard name="Makový koláč" size="S" priceCzk={29} remaining={null} inCart={0} onAdd={() => undefined} onChangeQty={() => undefined} />
          </div>
          <Stepper value={1} onChange={() => undefined} label="Rohlík" />
          <Stepper value={5} max={5} onChange={() => undefined} label="Bageta" />
        </section>

        <section className={styles.section} aria-labelledby="k-cart" id="kosik">
          <h2 id="k-cart" className="t-h2-s">Košík a vyzvednutí</h2>
          <ul className={styles.list}>
            <LineItem name="Máslový croissant" unitPriceCzk={35} qty={Math.max(qty, 1)} max={5} onChangeQty={setQty} />
          </ul>
          <div className={styles.slots} role="radiogroup" aria-label="Čas vyzvednutí">
            <TimeSlot name="slot" value="07" label="7:00–9:00" state="full" onSelect={setSlot} />
            <TimeSlot name="slot" value="09" label="9:00–11:00" state={slot === '09' ? 'selected' : 'free'} onSelect={setSlot} />
            <TimeSlot name="slot" value="11" label="11:00–12:00" state={slot === '11' ? 'selected' : 'free'} onSelect={setSlot} />
          </div>
        </section>
      </main>
      <CartBar count={qty} totalCzk={qty * 35} href="#kosik" />
      <Footer address="Lipová 12" phone="+420 601 234 567" email="objednavky@pekarnaulipy.cz" hours={['Út–Pá 7:00–18:00', 'So 7:00–12:00']} links={[]} />
      {toast ? (
        <div className={styles.toastArea}>
          <Toast message="Kváskový chléb je v košíku" actionLabel="Vrátit" onAction={() => undefined} onClose={() => setToast(false)} />
        </div>
      ) : null}
    </>
  );
}
