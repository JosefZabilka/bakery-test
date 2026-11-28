import { Link } from 'react-router';
import styles from './CancelTerms.module.css';

/**
 * Storno podmínky 101:10999: the short terms box (order page) or its content inside the dialog
 * opened from the Lhůta zrušení line (`bare`, the dialog has the title).
 */
export function CancelTerms({ phone, phoneHref, bare = false }: { phone: string; phoneHref: string; bare?: boolean }) {
  return (
    <section className={bare ? styles.bare : styles.box} aria-label={bare ? undefined : 'Storno podmínky'}>
      {bare ? null : <h2 className={styles.title}>Storno podmínky</h2>}
      <ul className={styles.list}>
        <li>Běžnou objednávku zrušíte sami do 18:00 den před vyzvednutím.</li>
        <li>Velké objednávky mají vlastní lhůtu. Vždy ji uvidíte u objednávky a v e-mailu.</li>
        <li>
          Po lhůtě už pečivo chystáme. Změnu nebo zrušení vyřešíte telefonem <a href={phoneHref}>{phone}</a>.
        </li>
        <li>Platíte až při vyzvednutí, takže zrušením o nic nepřijdete.</li>
      </ul>
      <Link to="/obchodni-podminky#zmena-a-zruseni" className={styles.link}>
        Celé obchodní podmínky
      </Link>
    </section>
  );
}
