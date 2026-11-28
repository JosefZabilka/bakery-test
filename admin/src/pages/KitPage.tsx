import { useState } from 'react';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Dialog, SidePanel } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { NavItem } from '../ui/NavItem';
import { Radio } from '../ui/Radio';
import { SkeletonRows } from '../ui/Skeleton';
import { Table } from '../ui/Table';
import { Tabs } from '../ui/Tabs';
import { Toggle } from '../ui/Toggle';
import { useToast } from '../ui/Toast';
import styles from './KitPage.module.css';

type Theme = 'auto' | 'light' | 'dark';
type Row = { id: number; time: string; name: string; status: 'Nová' | 'Potvrzená' | 'Vyzvednutá' | 'Zrušená'; total: string };
const TONE = { Nová: 'warning', Potvrzená: 'neutral', Vyzvednutá: 'success', Zrušená: 'danger' } as const;
const rows: Row[] = [
  { id: 2481, time: '7:00–9:00', name: 'Lenka Horáková', status: 'Nová', total: '257 Kč' },
  { id: 2482, time: '9:00–11:00', name: 'Petr Malý', status: 'Potvrzená', total: '1 290 Kč' },
  { id: 2479, time: '9:00–11:00', name: 'Eva Dvořáková', status: 'Vyzvednutá', total: '89 Kč' },
  { id: 2470, time: '11:00–13:00', name: 'Jan Novák', status: 'Zrušená', total: '120 Kč' },
];

/** Phase 0 preview of the admin UI kit (Admin – design system 0:1). */
export function KitPage() {
  const toast = useToast();
  const [theme, setTheme] = useState<Theme>('auto');
  const [tab, setTab] = useState('dnes');
  const [onWeb, setOnWeb] = useState(true);
  const [dialog, setDialog] = useState(false);
  const [panel, setPanel] = useState(false);

  const applyTheme = (t: Theme) => {
    setTheme(t);
    document.documentElement.classList.remove('light', 'dark');
    if (t !== 'auto') document.documentElement.classList.add(t);
  };

  return (
    <div className={styles.page}>
      <h1 className="t-page-title">Design kit administrace</h1>
      <fieldset className={styles.row}>
        <legend className="t-label">Barevný režim</legend>
        <Radio name="theme" label="Podle systému" checked={theme === 'auto'} onChange={() => applyTheme('auto')} />
        <Radio name="theme" label="Světlý" checked={theme === 'light'} onChange={() => applyTheme('light')} />
        <Radio name="theme" label="Tmavý" checked={theme === 'dark'} onChange={() => applyTheme('dark')} />
      </fieldset>

      <section className={styles.card} aria-labelledby="a-buttons">
        <h2 id="a-buttons" className="t-section-title">Tlačítka a štítky</h2>
        <div className={styles.row}>
          <Button icon="add">Nová rezervace</Button>
          <Button variant="secondary">Zrušit</Button>
          <Button variant="text">Zapomenuté heslo</Button>
          <Button variant="danger">Zrušit rezervaci</Button>
          <Button loading>Ukládáme</Button>
          <Button disabled>Nedostupné</Button>
          <Button size="lg">Zabaleno</Button>
        </div>
        <div className={styles.row}>
          <Badge tone="warning">Nová</Badge>
          <Badge>Potvrzená</Badge>
          <Badge tone="info">Ve výrobě</Badge>
          <Badge tone="success">Vyzvednutá</Badge>
          <Badge tone="danger">Zrušená</Badge>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="a-form">
        <h2 id="a-form" className="t-section-title">Formulář</h2>
        <div className={styles.grid}>
          <Input label="Název" defaultValue="Kváskový chléb" />
          <Input label="Cena" defaultValue="89" unit="Kč" inputMode="numeric" helper="Cena za kus." />
          <Input label="Denní limit" defaultValue="3" unit="ks" error="Limit nemůže být nižší než už rezervovaných 5 ks." />
          <Input label="Kategorie" defaultValue="Chléb" disabled />
        </div>
        <div className={styles.row}>
          <Checkbox label="Út" defaultChecked />
          <Checkbox label="St" />
          <Checkbox label="Část hotová" indeterminate readOnly />
          <Checkbox label="Ne" disabled />
          <Checkbox label="Zabaleno" size="lg" defaultChecked />
          <Toggle label="Na webu" checked={onWeb} onChange={(v) => { setOnWeb(v); toast.show({ message: v ? 'Zobrazeno na webu' : 'Skryto z webu', actionLabel: 'Vrátit', onAction: () => setOnWeb(!v) }); }} />
        </div>
        <Alert title="Nesprávný e-mail nebo heslo">Zkontrolujte je a zkuste to znovu. Po 5 pokusech přihlášení na 10 minut zamkneme.</Alert>
      </section>

      <section className={styles.card} aria-labelledby="a-nav">
        <h2 id="a-nav" className="t-section-title">Navigace</h2>
        <div style={{ width: 208 }}>
          <NavItem to="/kit" icon="receipt_long" label="Rezervace" count={12} />
          <NavItem to="/vyroba-ukazka" icon="bakery_dining" label="Výroba" />
          <NavItem to="/produkty-ukazka" icon="inventory_2" label="Produkty" />
        </div>
        <Tabs label="Den" idPrefix="kit" value={tab} onChange={setTab} tabs={[{ id: 'dnes', label: 'Dnes' }, { id: 'zitra', label: 'Zítra' }, { id: 'tyden', label: 'Týden' }]} />
        <div id="kit-panel" role="tabpanel" aria-labelledby={`kit-tab-${tab}`}>
          <Table
            caption="Rezervace"
            rows={rows}
            rowKey={(r) => r.id}
            muted={(r) => r.status === 'Vyzvednutá'}
            columns={[
              { key: 'time', header: 'Čas', cell: (r) => r.time, width: '120px' },
              { key: 'id', header: 'Č.', cell: (r) => r.id, width: '80px' },
              { key: 'name', header: 'Zákazník', cell: (r) => r.name },
              { key: 'status', header: 'Stav', cell: (r) => <Badge tone={TONE[r.status]}>{r.status}</Badge> },
              { key: 'total', header: 'Celkem', cell: (r) => r.total, align: 'right' },
            ]}
          />
        </div>
      </section>

      <section className={styles.card} aria-labelledby="a-overlays">
        <h2 id="a-overlays" className="t-section-title">Překryvy a načítání</h2>
        <div className={styles.row}>
          <Button variant="secondary" onClick={() => setDialog(true)}>Otevřít dialog</Button>
          <Button variant="secondary" onClick={() => setPanel(true)}>Otevřít panel</Button>
          <Button variant="secondary" onClick={() => toast.show({ message: 'Uloženo', actionLabel: 'Vrátit', onAction: () => undefined })}>Ukázat toast</Button>
        </div>
        <SkeletonRows rows={3} />
      </section>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Zrušit rezervaci č. 2481?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(false)}>Ponechat</Button>
            <Button variant="danger" onClick={() => setDialog(false)}>Zrušit rezervaci</Button>
          </>
        }
      >
        <p className="t-body t-secondary">Položky se vrátí do denního limitu a zákazník dostane e-mail.</p>
      </Dialog>
      <SidePanel open={panel} onClose={() => setPanel(false)} title="Upravit produkt" footer={<Button onClick={() => setPanel(false)}>Uložit</Button>}>
        <Input label="Název" defaultValue="Kváskový chléb" />
      </SidePanel>
    </div>
  );
}
