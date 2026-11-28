import { Link, useNavigate } from 'react-router';
import { cart, useCart } from '../cart/cart';
import { formatMoment } from '../lib/format';
import { Alert } from '../ui/Alert';
import styles from './EditBanner.module.css';

/** «Upravujete objednávku č. 2481» on Nabídka, Košík and checkout while an order is open for editing (Bragi's proposal). */
export function EditBanner() {
  const { editing } = useCart();
  const navigate = useNavigate();
  if (!editing) return null;
  const back = `/ucet/objednavky/${editing.number}`;
  return (
    <div className={styles.banner}>
      <Alert type="info" title={`Upravujete objednávku č. ${editing.number}`}>
        {`Změny uložíte tlačítkem dole.${editing.editUntil ? ` Upravit můžete do ${formatMoment(editing.editUntil)}.` : ''}`}
      </Alert>
      <Link
        to={back}
        className={styles.link}
        onClick={(e) => {
          e.preventDefault();
          cart.endEdit();
          void navigate(back);
        }}
      >
        Zrušit úpravy
      </Link>
    </div>
  );
}
