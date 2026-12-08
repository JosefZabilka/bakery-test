import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { SkeletonRows } from '../../ui/Skeleton';
import { pinProblem, useSetPin, useWorkshop } from './api';
import styles from './panels.module.css';

/** «Tablet pro dílnu» (no frame; Bragi T-1053 §7): 4-digit PIN of the shared device. */
export function WorkshopPanel({ onClose, onDone }: { onClose: () => void; onDone: (toast: string) => void }) {
  const workshop = useWorkshop();
  const setPin = useSetPin();
  const [pin, setPinValue] = useState('');
  const [pin2, setPin2] = useState('');
  const [errors, setErrors] = useState<{ pin?: string; pin2?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);

  const pinTouched = pin !== '' || pin2 !== '';
  const pending = setPin.isPending;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFailure(null);
    const next: typeof errors = {};
    if (pinTouched) {
      next.pin = pinProblem(pin) ?? undefined;
      if (!next.pin && pin !== pin2) next.pin2 = 'PINy se neshodují.';
    }
    setErrors(next);
    if (next.pin || next.pin2) return;
    if (!pinTouched) return onClose();
    try {
      await setPin.mutateAsync(pin);
      onDone('PIN pro dílnu je uložený. Tablet se přihlásí novým PINem.');
    } catch (err) {
      if (err instanceof ApiError && err.fields.pin) return setErrors({ pin: err.fields.pin });
      setFailure(err instanceof ApiError ? err.message : 'Změny se nepodařilo uložit.');
    }
  };

  const device = workshop.data?.device;

  return (
    <SidePanel
      open
      onClose={onClose}
      title="Tablet pro dílnu"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Zrušit
          </Button>
          <Button type="submit" form="workshop-form" icon="check" loading={pending} disabled={workshop.isPending}>
            Uložit
          </Button>
        </>
      }
    >
      {workshop.isPending ? (
        <SkeletonRows rows={4} label="Načítáme nastavení dílny…" />
      ) : workshop.isError ? (
        <div className={styles.form}>
          <Alert title="Nastavení dílny se nepodařilo načíst">Zkontrolujte připojení a zkuste to znovu.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void workshop.refetch()}>
            Zkusit znovu
          </Button>
        </div>
      ) : (
        <form id="workshop-form" className={styles.form} onSubmit={(e) => void onSubmit(e)} noValidate>
          {failure ? <Alert title="Změny se nepodařilo uložit">{failure}</Alert> : null}
          <p className="t-body t-secondary">
            {device?.pinSet ? 'PIN je nastavený. Vyplňte nový, jen když ho chcete změnit.' : 'Tablet v dílně se přihlašuje sdíleným PINem. Nastavte ho, ať se dá v dílně odškrtávat výroba.'}
            {device?.locked ? ' Tablet je teď zamčený po chybných pokusech; nový PIN ho odemkne.' : ''}
          </p>
          <div className={styles.pinRow}>
            <Input
              label={device?.pinSet ? 'Nový PIN (4 číslice)' : 'PIN (4 číslice)'}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={pin}
              onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))}
              error={errors.pin}
            />
            <Input label="PIN znovu" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} error={errors.pin2} />
          </div>
          <p className={styles.info}>
            <Icon name="info" />
            <span>PIN zadává celá dílna, sdělte ho jen pekařům. Po změně se tablet přihlásí novým PINem.</span>
          </p>
        </form>
      )}
    </SidePanel>
  );
}
