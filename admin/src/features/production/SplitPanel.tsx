import { useState } from 'react';
import { ApiError } from '../../api/client';
import type { Baker, OrderProduction } from '../../api/types';
import { plural } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { SidePanel } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { allItems } from './model';
import styles from './SplitPanel.module.css';

export type DraftPart = { key: string; id?: number; name: string; dueTime: string; bakerId: number | null };
export type DraftShare = { partKey: string; qty: string };
export type DraftItem = { itemId: number; name: string; qty: number; ticked: boolean; shares: DraftShare[] };
export type SplitDraft = { parts: DraftPart[]; items: DraftItem[] };

let seq = 0;
const newKey = () => `n${++seq}`;

/** V06 start: the current split, or for an unsplit order 2 parts «Část 1», «Část 2» with everything in Část 1. */
export function draftFrom(prod: OrderProduction): SplitDraft {
  const items = allItems(prod);
  const parts: DraftPart[] = prod.split
    ? prod.parts.map((p) => ({ key: `p${p.id}`, id: p.id, name: p.name, dueTime: p.dueTime ?? '', bakerId: p.baker?.id ?? null }))
    : [
        { key: newKey(), name: 'Část 1', dueTime: '', bakerId: null },
        { key: newKey(), name: 'Část 2', dueTime: '', bakerId: null },
      ];
  const first = parts[0]?.key ?? '';
  return {
    parts,
    items: items.map((i) => ({ itemId: i.id, name: i.name, qty: i.qty, ticked: i.status !== 'to_bake', shares: [{ partKey: i.partId !== null ? `p${i.partId}` : first, qty: '' }] })),
  };
}

export type SplitErrors = { parts: Record<string, string>; items: Record<number, string>; emptyParts: string[]; summary: string[] };

/** Validation on save (t1062 02 §6): names 1–60 and unique, every part has items, split quantities add up. */
export function validateSplit(d: SplitDraft): SplitErrors {
  const e: SplitErrors = { parts: {}, items: {}, emptyParts: [], summary: [] };
  const seen = new Map<string, string>();
  d.parts.forEach((p, i) => {
    const name = p.name.trim();
    const label = name && name.length <= 60 ? name : `Část ${i + 1}`;
    if (name === '') {
      e.parts[p.key] = 'Pojmenujte část, ať ji pekař najde.';
      e.summary.push(`Část ${i + 1} nemá název`);
    } else if (name.length > 60) {
      e.parts[p.key] = 'Název může mít nejvýš 60 znaků.';
      e.summary.push(`${label}: název je moc dlouhý`);
    } else if (seen.has(name.toLocaleLowerCase('cs'))) {
      e.parts[p.key] = 'Dvě části se jmenují stejně.';
      e.summary.push('Dvě části se jmenují stejně');
    }
    seen.set(name.toLocaleLowerCase('cs'), p.key);
    if (!d.items.some((it) => it.shares.some((s) => s.partKey === p.key))) {
      e.emptyParts.push(p.key);
      e.summary.push(`${label} nemá žádné položky`);
    }
  });
  for (const it of d.items) {
    if (it.shares.length < 2) continue;
    const nums = it.shares.map((s) => Number(s.qty));
    if (nums.some((n) => !Number.isInteger(n) || n < 1)) {
      e.items[it.itemId] = 'Zadejte u každé dávky celý počet kusů.';
      e.summary.push(`${it.name}: chybí počet kusů`);
      continue;
    }
    const total = nums.reduce((s, n) => s + n, 0);
    if (total !== it.qty) {
      e.items[it.itemId] = `Součet ${total} z ${it.qty} ks – ${total < it.qty ? `chybí ${it.qty - total}` : `přebývá ${total - it.qty}`} ks`;
      e.summary.push(`${it.name}: součet nesedí`);
    }
  }
  return e;
}

export const hasErrors = (e: SplitErrors) => e.summary.length > 0;

/** PUT /admin/reservations/{id}/parts body. */
export function splitPayload(d: SplitDraft) {
  return d.parts.map((p) => ({
    ...(p.id ? { id: p.id } : {}),
    name: p.name.trim(),
    dueTime: p.dueTime,
    bakerId: p.bakerId,
    items: d.items.flatMap((it) => it.shares.filter((s) => s.partKey === p.key).map((s) => (it.shares.length > 1 ? { itemId: it.itemId, qty: Number(s.qty) } : { itemId: it.itemId }))),
  }));
}

/** 15-minute steps from 4:00 to the end of the pickup window. */
export function timeOptions(until: string): string[] {
  const [h, m] = until.split(':').map(Number);
  const end = (h ?? 23) * 60 + (m ?? 0);
  const out: string[] = [];
  for (let t = 4 * 60; t <= end; t += 15) out.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  return out;
}

type Props = {
  open: boolean;
  number: number;
  windowEnd: string;
  production: OrderProduction;
  bakers: Baker[];
  initial: SplitDraft | null;
  onClose: (draft: SplitDraft | null) => void;
  onSave: (parts: ReturnType<typeof splitPayload>) => Promise<void>;
};

/** V06 Rozdělit na části – side panel. */
export function SplitPanel(props: Props) {
  return props.open ? <SplitPanelBody {...props} /> : null;
}

function SplitPanelBody({ number, windowEnd, production, bakers, initial, onClose, onSave }: Props) {
  const [start] = useState(() => initial ?? draftFrom(production));
  const [draft, setDraft] = useState<SplitDraft>(start);
  const [errors, setErrors] = useState<SplitErrors | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const dirty = initial !== null || JSON.stringify(draft) !== JSON.stringify(start);
  const times = timeOptions(windowEnd);

  const update = (next: SplitDraft) => {
    setDraft(next);
    if (errors) setErrors(validateSplit(next));
  };
  const setPart = (key: string, patch: Partial<DraftPart>) => update({ ...draft, parts: draft.parts.map((p) => (p.key === key ? { ...p, ...patch } : p)) });
  const addPart = () => update({ ...draft, parts: [...draft.parts, { key: newKey(), name: `Část ${draft.parts.length + 1}`, dueTime: '', bakerId: null }] });
  const removePart = (key: string) => {
    const rest = draft.parts.filter((p) => p.key !== key);
    const target = rest[0];
    if (!target) return;
    const removed = draft.parts.find((p) => p.key === key);
    const had = draft.items.filter((it) => it.shares.some((s) => s.partKey === key));
    setMoved(had.some((it) => it.ticked) ? `Položky z části «${removed?.name ?? ''}» se přesunuly do části «${target.name}», odškrtnutí zůstane.` : null);
    update({ parts: rest, items: draft.items.map((it) => ({ ...it, shares: it.shares.map((s) => (s.partKey === key ? { ...s, partKey: target.key } : s)) })) });
  };
  const setShare = (itemId: number, index: number, patch: Partial<DraftShare>) =>
    update({ ...draft, items: draft.items.map((it) => (it.itemId === itemId ? { ...it, shares: it.shares.map((s, i) => (i === index ? { ...s, ...patch } : s)) } : it)) });
  const splitQty = (itemId: number) =>
    update({
      ...draft,
      items: draft.items.map((it) => {
        if (it.itemId !== itemId) return it;
        const half = Math.floor(it.qty / 2);
        const shares = it.shares.length === 1 ? [{ ...it.shares[0]!, qty: String(it.qty - half) }, { partKey: draft.parts[1]?.key ?? it.shares[0]!.partKey, qty: String(half) }] : [...it.shares, { partKey: it.shares[0]!.partKey, qty: '' }];
        return { ...it, shares };
      }),
    });
  const removeShare = (itemId: number, index: number) =>
    update({ ...draft, items: draft.items.map((it) => (it.itemId === itemId ? { ...it, shares: it.shares.filter((_, i) => i !== index).map((s, _i, all) => (all.length === 1 ? { ...s, qty: '' } : s)) } : it)) });

  const save = async (parts: ReturnType<typeof splitPayload>) => {
    setSaving(true);
    setServerError(null);
    try {
      await onSave(parts);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && Object.keys(e.fields).length) {
        const partErrors: Record<string, string> = {};
        for (const [field, msg] of Object.entries(e.fields)) {
          const m = /^parts\.(\d+)\.name$/.exec(field);
          const p = m ? draft.parts[Number(m[1])] : undefined;
          if (p) partErrors[p.key] = msg;
        }
        setErrors({ parts: partErrors, items: {}, emptyParts: [], summary: Object.values(e.fields) });
      } else setServerError(e instanceof ApiError && e.status !== 0 && e.status < 500 ? e.message : 'Rozdělení se neuložilo. Zkuste to znovu.');
    } finally {
      setSaving(false);
    }
  };
  const submit = () => {
    const e = validateSplit(draft);
    setErrors(e);
    if (!hasErrors(e)) void save(splitPayload(draft));
  };

  return (
    <SidePanel
      open
      onClose={() => onClose(dirty ? draft : null)}
      title={`Rozdělit objednávku ${number}`}
      footer={
        <>
          {production.split ? (
            <Button variant={production.progress.items.baked > 0 ? 'danger' : 'text'} className={styles.unsplit} onClick={() => void save([])} disabled={saving}>
              Zrušit rozdělení
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => onClose(null)} disabled={saving}>
            Zrušit
          </Button>
          <Button icon="check" onClick={submit} loading={saving}>
            {saving ? 'Ukládám…' : 'Uložit části'}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        {serverError ? <Alert title={serverError} /> : null}
        {errors && hasErrors(errors) ? (
          <Alert title={errors.summary.length === 1 ? (errors.summary[0] ?? '') : `Opravte ${errors.summary.length} ${plural(errors.summary.length, 'chybu', 'chyby', 'chyb')} v rozdělení`}>
            {errors.summary.length > 1 ? (
              <ul className={styles.errorList}>
                {errors.summary.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            ) : null}
          </Alert>
        ) : null}

        <h3 className="t-section-title">Části</h3>
        <ol className={styles.parts}>
          {draft.parts.map((p, i) => {
            const err = errors?.parts[p.key];
            const empty = errors?.emptyParts.includes(p.key);
            return (
              <li key={p.key} className={styles.partRow}>
                <span className={styles.index} aria-hidden="true">
                  {i + 1}
                </span>
                <span className={styles.field}>
                  <label className="visually-hidden" htmlFor={`part-${p.key}-name`}>
                    Název části {i + 1}
                  </label>
                  <input
                    id={`part-${p.key}-name`}
                    className={`${styles.input} ${err ? styles.invalid : ''}`}
                    value={p.name}
                    maxLength={80}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `part-${p.key}-err` : undefined}
                    onChange={(e) => setPart(p.key, { name: e.target.value })}
                    onBlur={() => p.name.trim() === '' && setErrors((prev) => ({ ...(prev ?? validateSplit(draft)), parts: { ...(prev?.parts ?? {}), [p.key]: 'Pojmenujte část, ať ji pekař najde.' } }))}
                  />
                  {err ? (
                    <span id={`part-${p.key}-err`} className={styles.help}>
                      {err}
                    </span>
                  ) : null}
                  {empty ? (
                    <span className={styles.help}>
                      Část nemá žádné položky.{' '}
                      <button type="button" className={styles.inlineAction} onClick={() => removePart(p.key)} disabled={draft.parts.length < 2}>
                        Odebrat část
                      </button>
                    </span>
                  ) : null}
                </span>
                <label className="visually-hidden" htmlFor={`part-${p.key}-time`}>
                  Hotovo do (část {i + 1})
                </label>
                <span className={styles.selectWrap} style={{ width: 92 }}>
                  <select id={`part-${p.key}-time`} className={styles.select} value={p.dueTime} onChange={(e) => setPart(p.key, { dueTime: e.target.value })}>
                    <option value="">Kdykoli</option>
                    {times.map((t) => (
                      <option key={t} value={t}>
                        {t.replace(/^0/, '')}
                      </option>
                    ))}
                  </select>
                  <Icon name="keyboard_arrow_down" className={styles.chevron} />
                </span>
                <label className="visually-hidden" htmlFor={`part-${p.key}-baker`}>
                  Pekař (část {i + 1})
                </label>
                <span className={styles.selectWrap} style={{ width: 156 }}>
                  <select id={`part-${p.key}-baker`} className={styles.select} value={p.bakerId ?? ''} onChange={(e) => setPart(p.key, { bakerId: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Nikdo</option>
                    {bakers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <Icon name="keyboard_arrow_down" className={styles.chevron} />
                </span>
                <button type="button" className={styles.iconButton} onClick={() => removePart(p.key)} disabled={draft.parts.length < 2} aria-label={`Odebrat část ${p.name || i + 1}`}>
                  <Icon name="delete" />
                </button>
              </li>
            );
          })}
        </ol>
        {moved ? <p className={styles.warning}>{moved}</p> : null}
        <span>
          <Button variant="secondary" icon="add" onClick={addPart}>
            Přidat část
          </Button>
        </span>

        <h3 className="t-section-title">Položky do částí</h3>
        <p className="t-small t-muted">Každá položka patří do jedné části. Velké množství můžete rozdělit do více částí ikonou rozdělit.</p>
        <ul className={styles.items}>
          {draft.items.map((it) => (
            <li key={it.itemId} className={styles.itemBlock}>
              {it.shares.map((s, i) => (
                <div key={i} className={i === 0 ? styles.itemRow : `${styles.itemRow} ${styles.shareRow}`}>
                  <span className={styles.itemName}>{i === 0 ? it.name : <span aria-hidden="true">└</span>}</span>
                  {it.shares.length > 1 ? (
                    <span className={styles.qtyField}>
                      <label className="visually-hidden" htmlFor={`share-${it.itemId}-${i}`}>
                        Kusů {it.name}, dávka {i + 1}
                      </label>
                      <input id={`share-${it.itemId}-${i}`} className={styles.input} inputMode="numeric" value={s.qty} onChange={(e) => setShare(it.itemId, i, { qty: e.target.value.replace(/[^\d]/g, '') })} />
                      <span className="t-small t-muted">ks</span>
                    </span>
                  ) : (
                    <span className="t-secondary">{it.qty} ks</span>
                  )}
                  <label className="visually-hidden" htmlFor={`assign-${it.itemId}-${i}`}>
                    Část pro {it.name}
                    {it.shares.length > 1 ? `, dávka ${i + 1}` : ''}
                  </label>
                  <span className={styles.selectWrap} style={{ width: 130 }}>
                    <select id={`assign-${it.itemId}-${i}`} className={styles.select} value={s.partKey} onChange={(e) => setShare(it.itemId, i, { partKey: e.target.value })}>
                      {draft.parts.map((p, pi) => (
                        <option key={p.key} value={p.key}>
                          {p.name.trim() || `Část ${pi + 1}`}
                        </option>
                      ))}
                    </select>
                    <Icon name="keyboard_arrow_down" className={styles.chevron} />
                  </span>
                  {i === 0 ? (
                    <button type="button" className={styles.iconButton} onClick={() => splitQty(it.itemId)} title="Rozdělit množství" aria-label={`Rozdělit množství: ${it.name}`} disabled={it.qty < 2}>
                      <Icon name="call_split" />
                    </button>
                  ) : (
                    <button type="button" className={styles.iconButton} onClick={() => removeShare(it.itemId, i)} aria-label={`Odebrat dávku ${i + 1}: ${it.name}`}>
                      <Icon name="close" />
                    </button>
                  )}
                </div>
              ))}
              {errors?.items[it.itemId] ? <p className={styles.help}>{errors.items[it.itemId]}</p> : null}
            </li>
          ))}
        </ul>
      </div>
    </SidePanel>
  );
}
