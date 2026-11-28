import { useState, type ReactNode } from 'react';
import { formatMoment } from '../lib/format';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { CancelTerms } from './CancelTerms';
import styles from './CancelDeadline.module.css';

type Props = {
  /** Server deadline; null = self-cancel switched off. */
  cancelUntil: string | null;
  /** The deadline is over → Po lhůtě tone. */
  passed?: boolean;
  phone: string;
  phoneHref: string;
  /** Show the «Storno podmínky» link (opens the short terms). */
  termsLink?: boolean;
  /** Sentence before the deadline («Na sobotu 28. 11. objednáte do pá 18:00.»). */
  lead?: ReactNode;
  /** Words before the date. */
  prefix?: string;
  /** Words after the date («, i bez přihlášení»). */
  suffix?: string;
};

/** Lhůta zrušení 101:10983: Tone Výchozí (schedule icon) / Po lhůtě (call icon). */
export function CancelDeadline({ cancelUntil, passed = false, phone, phoneHref, termsLink = true, lead, prefix = 'Zrušit můžete sami do', suffix = '' }: Props) {
  const [termsOpen, setTermsOpen] = useState(false);
  const late = passed || cancelUntil === null;
  return (
    <div className={`${styles.line} ${late ? styles.late : ''}`}>
      <Icon name={late ? 'call' : 'schedule'} size={20} className={styles.icon} />
      <p className={styles.text}>
        {lead ? <>{lead} </> : null}
        {late ? (
          <>
            Online už zrušit nejde. Zavolejte <a href={phoneHref}>{phone}</a>.
          </>
        ) : (
          <>
            {prefix} {formatMoment(cancelUntil)}
            {suffix}.
          </>
        )}
        {termsLink ? (
          <>
            {' '}
            <button type="button" className={styles.link} onClick={() => setTermsOpen(true)} aria-haspopup="dialog">
              Storno podmínky
            </button>
          </>
        ) : null}
      </p>
      {termsLink ? (
        <Dialog
          open={termsOpen}
          title="Storno podmínky"
          onClose={() => setTermsOpen(false)}
          actions={
            <Button variant="secondary" fullWidth onClick={() => setTermsOpen(false)}>
              Rozumím
            </Button>
          }
        >
          <CancelTerms phone={phone} phoneHref={phoneHref} bare />
        </Dialog>
      ) : null}
    </div>
  );
}
