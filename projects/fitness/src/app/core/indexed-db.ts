/**
 * The app's RowStore: IndexedDB, loaded whole before the first screen renders.
 *
 * One object store, `rows`, holds every collection, each row under the key
 * `[collection, id]` — so a new collection needs no schema upgrade, and a
 * mutation writes the one row it touched rather than the whole list (a year
 * of set-by-set logging is a lot to re-save on every keystroke).
 *
 * Opening it also MOVES what an older version kept in localStorage: the rows
 * are copied in, and only once that transaction has committed is the old key
 * removed. The copy merges by id: running it twice doubles nothing, and rows
 * added during a session that fell back to localStorage are picked up next
 * time (a row IndexedDB already holds keeps its IndexedDB version).
 */
import { Injectable } from '@angular/core';

import { DB_PREFIX, Identified, RowChange, RowStore } from './local-db';

const DB_NAME = 'fitness';
const DB_VERSION = 1;
const STORE = 'rows';
const CHANNEL = 'fitness.rows';

type Key = [string, string];

/** Every key of one collection: `[name]` sorts before `[name, id]`, and `[name, []]` after it — an array sorts after any string. */
const collectionRange = (name: string) => IDBKeyRange.bound([name], [name, []]);

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });

const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
  };
  return result(request);
}

/**
 * The rows of an older version's localStorage collection that IndexedDB does
 * not have yet — by id, so nothing is doubled. Pure, and exported for its spec.
 */
export function legacyRowsToMove(existing: readonly unknown[], legacy: unknown): Identified[] {
  if (!Array.isArray(legacy)) return [];
  const have = new Set(existing.map((row) => (row as Identified).id));
  return legacy.filter((row): row is Identified => !!row && typeof (row as Identified).id === 'string' && !have.has((row as Identified).id));
}

/** The localStorage keys of an older version's COLLECTIONS: arrays under `fitness.v1.*` (the profile and AI key are single values, and stay). */
function legacyCollections(): { key: string; name: string; rows: unknown[] }[] {
  const found: { key: string; name: string; rows: unknown[] }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(`${DB_PREFIX}.`)) continue;
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(value)) found.push({ key, name: key.slice(DB_PREFIX.length + 1), rows: value });
    } catch {
      // Not JSON: not ours to move.
    }
  }
  return found;
}

@Injectable({ providedIn: 'root' })
export class IndexedDbRows implements RowStore {
  private db: IDBDatabase | null = null;
  private loaded = new Map<string, unknown[]>();
  private readonly watchers = new Map<string, ((rows: unknown[]) => void)[]>();
  private channel: BroadcastChannel | null = null;

  /** True once the database is open and loaded; until then (or if it never opens) the app stays on localStorage. */
  ready = false;

  /**
   * Opens the database, moves anything still in localStorage into it, and
   * loads every row. Run once, before the app renders (`app.config.ts`).
   * Resolves false — and the app keeps using localStorage — where IndexedDB
   * cannot open, such as some private-browsing modes.
   */
  async open(): Promise<boolean> {
    try {
      if (typeof indexedDB === 'undefined') return false;
      const db = await openDatabase();

      const loaded = new Map<string, unknown[]>();
      const tx = db.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const [keys, values] = await Promise.all([result(store.getAllKeys()), result(store.getAll())]);
      keys.forEach((key, i) => {
        const [name] = key as Key;
        (loaded.get(name) ?? loaded.set(name, []).get(name)!).push(values[i]);
      });

      await this.moveLegacy(db, loaded);

      this.db = db;
      this.loaded = loaded;
      this.channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
      this.channel?.addEventListener('message', (event: MessageEvent<{ name?: string }>) => {
        if (event.data?.name) void this.refresh(event.data.name);
      });
      this.ready = true;
      return true;
    } catch (error) {
      console.error('[fitness] IndexedDB could not open — keeping data in localStorage', error);
      return false;
    }
  }

  read(name: string): unknown[] | null {
    return this.loaded.get(name) ?? null;
  }

  write(name: string, rows: readonly Identified[], change: RowChange): void {
    if (!this.db) return;
    const tx = this.db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    if (change === 'all') {
      store.delete(collectionRange(name));
      for (const row of rows) store.put(row, [name, row.id]);
    } else {
      for (const row of change.put ?? []) store.put(row, [name, row.id]);
      for (const id of change.remove ?? []) store.delete([name, id]);
    }
    done(tx).then(
      () => this.channel?.postMessage({ name }),
      (error) => console.error(`[fitness] could not persist "${name}"`, error),
    );
    // Commit now rather than when the task ends: a write made just before the
    // app is swiped away should not be the one that is lost.
    tx.commit?.();
  }

  watch(name: string, changed: (rows: unknown[]) => void): void {
    this.watchers.set(name, [...(this.watchers.get(name) ?? []), changed]);
  }

  /** Another tab wrote `name`: read it again and hand it to the collection. */
  private async refresh(name: string): Promise<void> {
    if (!this.db) return;
    const rows = await result(this.db.transaction(STORE, 'readonly').objectStore(STORE).getAll(collectionRange(name)));
    for (const changed of this.watchers.get(name) ?? []) changed(rows);
  }

  private async moveLegacy(db: IDBDatabase, loaded: Map<string, unknown[]>): Promise<void> {
    const legacy = legacyCollections();
    if (!legacy.length) return;
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const moved = legacy.map(({ name, rows }) => {
      const fresh = legacyRowsToMove(loaded.get(name) ?? [], rows);
      for (const row of fresh) store.put(row, [name, row.id]);
      return { name, fresh };
    });
    await done(tx);
    // Committed: now the old copies can go, and the rows join what was loaded.
    for (const { name, fresh } of moved) loaded.set(name, [...(loaded.get(name) ?? []), ...fresh]);
    for (const { key } of legacy) localStorage.removeItem(key);
  }
}

/**
 * Asks the browser not to clear the app's storage when the device runs low —
 * the logs AND the ~150 MB exercise library the service worker keeps. Only
 * offered on a secure origin (the deployed app, not the LAN dev server), and
 * granted or not at the browser's discretion; an installed app usually is.
 */
export function requestPersistentStorage(): void {
  void globalThis.navigator?.storage?.persist?.().catch(() => false);
}
