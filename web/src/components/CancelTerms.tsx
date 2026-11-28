import { Link } from 'react-router';
import styles from './CancelTerms.module.css';

/** Storno podmínky (101:10999): the short terms, shown on the order page, in a dialog and in the e-mails. */
export function CancelTerms({ phone, phoneHref }: { phone: string; phoneHref: string }) {
  return (
    <div className={styles.terms}>
      <ul className={styles.list}>
        <li>Objednávku můžete zrušit sami zdarma do lhůty uvedené u objednávky, bez přihlášení přes odkaz z e-mailu.</li>
        <li>Běžnou objednávku zrušíte do 18:00 předchozího dne, velkou (od 20 kusů nebo 1 500 Kč) do 18:00 dva dny předem.</li>
        <li>
          Po lhůtě už pečeme pro vás, zrušení proto jen po domluvě na telefonu <a href={phoneHref}>{phone}</a>.
        </li>
        <li>Platíte až při vyzvednutí, při zrušení tedy nic nevracíme.</li>
      </ul>
      <p className={styles.more}>
        Celé znění najdete v <Link to="/obchodni-podminky">obchodních podmínkách</Link>.
      </p>
    </div>
  );
}
