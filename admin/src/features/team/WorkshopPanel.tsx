import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Input } from '../../ui/Input';
import { SkeletonRows } from '../../ui/Skeleton';
import { pinProblem, useSaveBakers, useSetPin, useWorkshop } from './api';
import styles from './panels.module.css';

/**
 * «Tablet pro dílnu» (no frame; Bragi T-1053 §7): 4-digit PIN of the shared device and the free
 * baker names of the workshop picker (users with role Pekař are listed automatically).
 */
export function WorkshopPanel({ onClose, onDone }: { onClose: () => void; onDone: (toast: string) => void }) {
  const workshop = useWorkshop();
  const setPin = useSetPin();
  const saveBakers = useSaveBakers();
  const [pin, setPinValue] = useState('');
  const [pin2, setPin2] = useState('');
  const [errors, setErrors] = useState<{ pin?: string; pin2?: string; name?: string }>({});
  const [edited, setNames] = useState<string[] | null>(null);
  const [newName, setNewName] = useState('');
  const [failure, setFailure] = useState<string | null>(null);

  const loadedNames = workshop.data?.bakers.filter((b) => b.source === 'name').map((b) => b.name);
  // Free names as loaded until the owner edits them.
  const names = edited ?? loadedNames ?? null;

  const pinTouched = pin !== '' || pin2 !== '';
  const namesChanged = names !== null && loadedNames !== undefined && names.join('\n') !== loadedNames.join('\n');
  const pending = setPin.isPending || saveBakers.isPending;

  const addName = () => {
    const value = newName.trim();
    if (!value) return;
    if (value.length > 80) return setErrors((e) => ({ ...e, name: 'Jméno může mít nejvýš 80 znaků.' }));
    if ((names ?? []).some((n) => n.toLocaleLowerCase('cs') === value.toLocaleLowerCase('cs'))) return setErrors((e) => ({ ...e, name: 'Tohle jméno už v seznamu je.' }));
    if ((names ?? []).length >= 30) return setErrors((e) => ({ ...e, name: 'Seznam může mít nejvýš 30 jmen.' }));
    setErrors((e) => ({ ...e, name: undefined }));
    setNames([...(names ?? []), value]);
    setNewName('');
  };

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
    if (!pinTouched && !namesChanged) return onClose();
    try {
      if (pinTouched) await setPin.mutateAsync(pin);
      if (namesChanged && names) await saveBakers.mutateAsync(names);
      onDone(pinTouched ? 'PIN pro dílnu je uložený. Tablet se přihlásí novým PINem.' : 'Seznam pekařů je uložený.');
    } catch (err) {
      if (err instanceof ApiError && err.fields.pin) return setErrors({ pin: err.fields.pin });
      setFailure(err instanceof ApiError ? err.message : 'Změny se nepodařilo uložit.');
    }
  };

  const device = workshop.data?.device;
  const userBakers = workshop.data?.bakers.filter((b) => b.source === 'user') ?? [];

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
          <section className={styles.section} aria-labelledby="bakers-title">
            <h3 id="bakers-title" className="t-label">
              Kdo peče (výběr na tabletu)
            </h3>
            <p className="t-small t-muted">Uživatelé s rolí Pekař jsou v seznamu sami. Přidejte jména těch, kdo do administrace nechodí.</p>
            <ul className={styles.bakers}>
              {userBakers.map((b) => (
                <li key={`u-${b.staffUserId}`} className={styles.baker}>
                  <span>{b.name}</span>
                  <span className="t-small t-muted">Pekař (uživatel)</span>
                </li>
              ))}
              {(names ?? []).map((n) => (
                <li key={`n-${n}`} className={styles.baker}>
                  <span>{n}</span>
                  <Button variant="text" icon="close" aria-label={`Odebrat ${n}`} onClick={() => setNames((names ?? []).filter((x) => x !== n))}>
                    <span className="visually-hidden">Odebrat</span>
                  </Button>
                </li>
              ))}
              {userBakers.length === 0 && (names ?? []).length === 0 ? <li className="t-small t-muted">Zatím tu nikdo není.</li> : null}
            </ul>
            <div className={styles.addRow}>
              <Input
                label="Přidat jméno"
                value={newName}
                maxLength={80}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addName();
                  }
                }}
                error={errors.name}
              />
              <Button variant="secondary" icon="add" onClick={addName}>
                Přidat
              </Button>
            </div>
          </section>
        </form>
      )}
    </SidePanel>
  );
}
