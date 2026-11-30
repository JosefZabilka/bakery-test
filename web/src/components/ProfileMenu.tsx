import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { auth, signedOut } from '../account/api';
import { cart } from '../cart/cart';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/icons';
import styles from './ProfileMenu.module.css';

const ITEMS: { href: string; label: string; icon: IconName }[] = [
  { href: '/ucet', label: 'Objednávky', icon: 'receipt_long' },
  { href: '/ucet/kontakt', label: 'Kontakt a adresa', icon: 'person' },
];

/** Signs out on this device; the profile data leaves the cache, an open edit is dropped. */
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const logout = async () => {
    setBusy(true);
    try {
      await auth.logout();
    } catch {
      // 401 = already signed out; offline: the cookie stays, but the page still forgets the profile.
    } finally {
      cart.endEdit();
      signedOut(queryClient);
      setBusy(false);
      void navigate('/prihlaseni', { replace: true });
    }
  };
  return { logout, busy };
}

/** W-D08 side menu (desktop only, sticky): «Kontakt a adresa» is active on its page, «Objednávky» on the profile and its order details. */
export function ProfileMenu() {
  const { logout, busy } = useLogout();
  const active = useLocation().pathname === '/ucet/kontakt' ? '/ucet/kontakt' : '/ucet';
  return (
    <nav className={styles.menu} aria-label="Profil">
      <ul className={styles.list}>
        {ITEMS.map((item) => (
          <li key={item.href}>
            <Link to={item.href} className={`${styles.item} ${item.href === active ? styles.active : ''}`} aria-current={item.href === active ? 'true' : undefined}>
              <Icon name={item.icon} size={20} />
              {item.label}
            </Link>
          </li>
        ))}
        <li>
          <button type="button" className={styles.item} onClick={() => void logout()} disabled={busy}>
            <Icon name="logout" size={20} />
            Odhlásit se
          </button>
        </li>
      </ul>
    </nav>
  );
}
