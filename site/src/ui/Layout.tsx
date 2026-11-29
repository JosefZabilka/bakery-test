import type { ReactNode } from 'react';
import { Footer } from './Footer';
import { Header } from './Header';

export function Layout({ path, children }: { path: string; children: ReactNode }) {
  return (
    <>
      <a href="#obsah" className="skip-link">
        Přeskočit na obsah
      </a>
      <Header path={path} />
      <main id="obsah" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </>
  );
}
