import { useState } from 'react';
import { ApiError } from '../../api/client';
import { plural } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { Radio } from '../../ui/Radio';
import { useAnonymise, useDeleteCustomer, type CustomerDetail } from './api';
import styles from './GdprDialog.module.css';

/**
 * K10: anonymise (recommended) or delete completely (only with 0 orders; the server refuses with
 * 409 too), confirmed by typing the customer's e-mail (customer number when there is none).
 */
export function GdprDialog({ customer, orderCount, onClose, onAnonymised, onDeleted }: { customer: CustomerDetail; orderCount: number; onClose: () => void; onAnonymised: () => void; onDeleted: () => void }) {
  const anonymise = useAnonymise();
  const remove = useDeleteCustomer();
  const canDelete = customer.canDelete && orderCount === 0;
  const [mode, setMode] = useState<'anonymise' | 'delete'>('anonymise');
  const [typed, setTyped] = useState('');
  const expected = customer.email ?? String(customer.number);
  const matches = typed.trim().toLowerCase() === expected.toLowerCase();
  const pending = anonymise.isPending || remove.isPending;
  const error = anonymise.error ?? remove.error;

  const confirm = () => {
    if (!matches) return;
    if (mode === 'delete') remove.mutate({ id: customer.id, confirmEmail: typed.trim() }, { onSuccess: onDeleted });
    else anonymise.mutate({ id: customer.id, confirmEmail: typed.trim() }, { onSuccess: onAnonymised });
  };

  return (
    <Dialog
      open
      onClose={() => !pending && onClose()}
      title="Odstranit osobní údaje zákazníka?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Ponechat údaje
          </Button>
          <Button variant="danger" icon="person_off" disabled={!matches} loading={pending} onClick={confirm}>
            {mode === 'delete' ? 'Smazat účet' : 'Anonymizovat údaje'}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <p className="t-body t-secondary">{`${customer.name}: vyberte, co se má stát. Tohle už nepůjde vrátit.`}</p>
        <div role="radiogroup" aria-label="Co se má stát" className={styles.options}>
          <Radio
            name="gdpr-mode"
            className={`${styles.option} ${mode === 'anonymise' ? styles.selected : ''}`}
            checked={mode === 'anonymise'}
            onChange={() => setMode('anonymise')}
            label={
              <span className={styles.text}>
                <span className="t-body-strong">Anonymizovat (doporučeno)</span>
                <span className="t-small t-secondary">
                  {`Smažeme jméno, e-mail, telefon, adresu a poznámku a zrušíme účet. ${orderCount} ${plural(orderCount, 'objednávka zůstane', 'objednávky zůstanou', 'objednávek zůstane')} ve statistikách a účetnictví jako „Anonymizovaný zákazník #${customer.id}“.`}
                </span>
              </span>
            }
          />
          <Radio
            name="gdpr-mode"
            className={`${styles.option} ${mode === 'delete' ? styles.selected : ''} ${canDelete ? '' : styles.disabled}`}
            checked={mode === 'delete'}
            disabled={!canDelete}
            onChange={() => setMode('delete')}
            label={
              <span className={styles.text}>
                <span className="t-body-strong">Smazat účet úplně</span>
                <span className="t-small">
                  {canDelete
                    ? 'Smažeme účet i všechny údaje. Zákazník nemá žádné objednávky.'
                    : `Jen pro zákazníky bez objednávek. Tento zákazník má ${orderCount} ${plural(orderCount, 'objednávku', 'objednávky', 'objednávek')}, ty musí zůstat kvůli účetnictví.`}
                </span>
              </span>
            }
          />
        </div>
        <Input
          label={customer.email ? 'Pro potvrzení napište e-mail zákazníka' : 'Pro potvrzení napište číslo zákazníka'}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && confirm()}
          helper={matches ? undefined : `Napište přesně ${expected}.`}
        />
        {matches ? (
          <p className={styles.match} role="status">
            <Icon name="check" size={16} /> Shoduje se – můžete pokračovat.
          </p>
        ) : null}
        <p className={styles.tip}>
          <Icon name="info" />
          <span>Chce-li zákazník své údaje dostat, nejdřív je exportujte a pošlete mu je.</span>
        </p>
        {error ? <Alert title="Údaje se nepodařilo odstranit">{error instanceof ApiError ? error.message : 'Zkuste to znovu.'}</Alert> : null}
      </div>
    </Dialog>
  );
}
