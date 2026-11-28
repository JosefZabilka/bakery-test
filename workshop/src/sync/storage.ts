// Where the offline queue lives between reloads: IndexedDB on the device (T06 «Změny zůstanou v tabletu»),
// memory in tests or when the browser has no IndexedDB (private mode): then the queue lasts until a reload.
import type { Problem, QueuedEvent } from './queue';

export type Persisted = { queue: QueuedEvent[]; problems: Problem[] };

export interface QueueStorage {
  load(): Promise<Persisted | null>;
  save(data: Persisted): Promise<void>;
}

export function memoryStorage(initial: Persisted | null = null): QueueStorage & { data: Persisted | null } {
  const store = {
    data: initial,
    load: async () => store.data,
    save: async (data: Persisted) => {
      store.data = structuredClone(data);
    },
  };
  return store;
}

const DB = 'bakery-workshop';
const STORE = 'state';
const KEY = 'queue-v1';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export function indexedDbStorage(): QueueStorage {
  let db: Promise<IDBDatabase> | null = null;
  const conn = () => (db ??= open());
  const run = <T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) =>
    conn().then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          const tx = d.transaction(STORE, mode);
          const req = op(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req.result);
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
        }),
    );
  return {
    load: async () => ((await run('readonly', (s) => s.get(KEY))) as Persisted | undefined) ?? null,
    save: async (data) => {
      await run('readwrite', (s) => s.put(data, KEY));
    },
  };
}

export function defaultStorage(): QueueStorage {
  if (typeof indexedDB === 'undefined') return memoryStorage();
  const idb = indexedDbStorage();
  const fallback = memoryStorage();
  // A broken IndexedDB (quota, Safari private mode) must not stop ticking: fall back to memory.
  let broken = false;
  return {
    load: () => (broken ? fallback.load() : idb.load().catch(() => ((broken = true), fallback.load()))),
    save: (data) =>
      broken
        ? fallback.save(data)
        : idb.save(data).catch((e: unknown) => {
            console.warn('Offline queue: IndexedDB unavailable, keeping changes in memory.', e);
            broken = true;
            return fallback.save(data);
          }),
  };
}
