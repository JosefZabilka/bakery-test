import { useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Baker } from '../api/types';
import { workshopApi } from '../api/workshop';
import { useStored } from '../hooks';
import { BAKER_KEY } from '../session';
import { BakerPicker } from './BakerPicker';

type Chosen = { id: number; name: string } | null;
type Ctx = {
  baker: Chosen;
  bakers: Baker[];
  setBaker: (b: Chosen) => void;
  openPicker: () => void;
  /** Runs `then` with the baker; on the first tick without one, the picker opens first (04 §4). */
  withBaker: (then: (b: Chosen) => void) => void;
};

const BakerContext = createContext<Ctx | null>(null);

export function useBakers() {
  return useQuery({ queryKey: ['bakers'], queryFn: workshopApi.bakers, staleTime: 5 * 60_000 });
}

export function BakerProvider({ variant, children }: { variant: 'sheet' | 'popover'; children: ReactNode }) {
  const [baker, setStored] = useStored<Chosen>(BAKER_KEY, null);
  const loaded = useBakers().data;
  const bakers = useMemo(() => loaded ?? [], [loaded]);
  const [open, setOpen] = useState(false);
  const pending = useRef<((b: Chosen) => void) | null>(null);
  const setBaker = useCallback((b: Chosen) => setStored(b), [setStored]);
  // A remembered baker who left the list (owner removed the name) is dropped once the list is known.
  const current = baker && bakers.length > 0 && !bakers.some((b) => b.id === baker.id) ? null : baker;

  const withBaker = useCallback(
    (then: (b: Chosen) => void) => {
      if (current || bakers.length === 0) {
        then(current);
        return;
      }
      pending.current = then;
      setOpen(true);
    },
    [current, bakers.length],
  );
  const value = useMemo(() => ({ baker: current, bakers, setBaker, openPicker: () => setOpen(true), withBaker }), [current, bakers, setBaker, withBaker]);

  return (
    <BakerContext.Provider value={value}>
      {children}
      {open ? (
        <BakerPicker
          variant={variant}
          bakers={bakers}
          selectedId={current?.id ?? null}
          onClose={() => {
            pending.current = null;
            setOpen(false);
          }}
          onChoose={(b) => {
            const chosen = { id: b.id, name: b.name };
            setBaker(chosen);
            setOpen(false);
            const then = pending.current;
            pending.current = null;
            then?.(chosen);
          }}
        />
      ) : null}
    </BakerContext.Provider>
  );
}

export function useBaker(): Ctx {
  const ctx = useContext(BakerContext);
  if (!ctx) throw new Error('useBaker needs <BakerProvider>');
  return ctx;
}
