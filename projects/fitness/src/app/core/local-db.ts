/**
 * The storage layer: signal-backed collections, persisted row by row.
 *
 * The fitness app has no backend: meals, logs and the profile live on the
 * phone. `Collection<T>` holds the rows in a signal and writes through to a
 * `RowStore` on every mutation, so a screen re-renders the moment a modal
 * saves without anybody calling a reload.
 *
 * **Where the rows go.** The app provides IndexedDB (`indexed-db.ts`), opened
 * and loaded once before it renders, so reading stays synchronous — no loading
 * state for data already on the device. localStorage is capped at about 5 MB
 * per site, and a full one does not fail loudly: the write is refused, the new
 * meal stays on screen, and it is gone on the next reload. A few years of
 * meals would reach that. localStorage remains the store for specs (which
 * seed and read it directly) and the fallback where IndexedDB cannot open.
 *
 * A second tab (or the installed app beside a browser tab) adopts the other's
 * writes instead of overwriting them on its next save — each RowStore reports
 * another tab's change through `watch`.
 */
import { InjectionToken, Injectable, Signal, WritableSignal, inject, signal } from '@angular/core';
import { Observable, ReplaySubject } from 'rxjs';

/** Everything is stored under this prefix; the version is a migration hook. */
export const DB_PREFIX = 'fitness.v1';

export const dbKey = (name: string): string => `${DB_PREFIX}.${name}`;

export interface Identified {
  id: string;
}

/** Crypto-strength where available, timestamp-based where it is not. */
export function newId(): string {
  const crypto = globalThis.crypto;
  if (crypto && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const nowIso = (): string => new Date().toISOString();

/** Which rows a mutation touched — so a store can save just those — or `'all'` after a replace. */
export type RowChange = { put?: readonly Identified[]; remove?: readonly string[] } | 'all';

/** Where a collection's rows are kept. */
export interface RowStore {
  /** The saved rows of `name`, or null if it has none. Synchronous: read from what is already in memory. */
  read(name: string): unknown[] | null;
  /** Saves a change. `rows` is the whole collection after it, for a store that can only save it whole. */
  write(name: string, rows: readonly Identified[], change: RowChange): void;
  /** Calls back when ANOTHER tab changed `name`, with its rows. */
  watch(name: string, changed: (rows: unknown[]) => void): void;
}

function readLocal(name: string): unknown[] | null {
  try {
    const raw = localStorage.getItem(dbKey(name));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    // A corrupt entry must not take the app down on boot.
    return null;
  }
}

/** The whole collection as one JSON array under `fitness.v1.<name>` — what the app used before IndexedDB. */
export const localStorageRows: RowStore = {
  read: readLocal,
  write(name, rows) {
    try {
      localStorage.setItem(dbKey(name), JSON.stringify(rows));
    } catch (error) {
      console.error(`[fitness] could not persist "${name}"`, error);
    }
  },
  watch(name, changed) {
    globalThis.addEventListener?.('storage', (event) => {
      if ((event as StorageEvent).key === dbKey(name)) changed(readLocal(name) ?? []);
    });
  },
};

/** The RowStore every collection writes to. localStorage unless the app provides another — see `app.config.ts`. */
export const ROW_STORE = new InjectionToken<RowStore>('ROW_STORE', { providedIn: 'root', factory: () => localStorageRows });

/**
 * Newest first, as `insert` keeps them. A store that saves row by row gives
 * them back in key order, and the one list shown as stored — the user's own
 * foods — would come back shuffled.
 */
export function newestFirst<T>(rows: readonly T[]): T[] {
  const created = (row: T) => String((row as { createdAt?: unknown }).createdAt ?? '');
  return [...rows].sort((a, b) => created(b).localeCompare(created(a)));
}

/**
 * Every collection that has been created, by name — so a backup can read and
 * restore them without each store exposing its own. A collection joins when
 * its store is first injected; see `BackupService`, which injects them all.
 */
@Injectable({ providedIn: 'root' })
export class CollectionRegistry {
  private readonly byName = new Map<string, Collection<Identified>>();

  add(name: string, collection: Collection<Identified>): void {
    this.byName.set(name, collection);
  }

  get(name: string): Collection<Identified> | undefined {
    return this.byName.get(name);
  }
}

/**
 * One persisted array of records.
 *
 * `rows` is the read side (a signal, so templates and `computed` track it) and
 * `changes$` is the same thing for the list screens, which need an observable
 * to hand to `provideDataTable`. Both are fed by the same private state.
 *
 * Constructed in a store's field initializer, which is what lets it
 * `inject` its RowStore.
 */
export class Collection<T extends Identified> {
  private readonly state = signal<readonly T[]>([]);
  private readonly stream = new ReplaySubject<readonly T[]>(1);
  private readonly store = inject(ROW_STORE);

  /** The rows, newest write wins. Never mutated in place. */
  readonly rows: Signal<readonly T[]> = this.state.asReadonly();

  /** Emits the current rows immediately, then again after every change. */
  readonly changes$: Observable<readonly T[]> = this.stream.asObservable();

  constructor(
    private readonly name: string,
    /** Repairs rows written by an older version (or by a hand-edited backup). */
    private readonly normalize: (row: unknown) => T | null = (row) => row as T,
  ) {
    this.adopt(this.store.read(this.name) ?? []);
    // Another tab wrote this collection — adopt its rows rather than ours.
    this.store.watch(this.name, (rows) => this.adopt(rows));
    inject(CollectionRegistry).add(this.name, this as unknown as Collection<Identified>);
  }

  byId(id: string): T | undefined {
    return this.state().find((row) => row.id === id);
  }

  /** Replace the whole collection — used by restore and by seeding. */
  replaceAll(rows: readonly T[]): void {
    this.commit(rows, 'all');
  }

  insert(row: T): T {
    this.commit([row, ...this.state()], { put: [row] });
    return row;
  }

  /** Merge a patch into one row. A missing id is a no-op, not a throw. */
  update(id: string, patch: Partial<T>): T | undefined {
    let updated: T | undefined;
    const rows = this.state().map((row) => {
      if (row.id !== id) return row;
      updated = { ...row, ...patch };
      return updated;
    });
    if (updated) this.commit(rows, { put: [updated] });
    return updated;
  }

  remove(id: string): void {
    if (!this.byId(id)) return;
    this.commit(
      this.state().filter((row) => row.id !== id),
      { remove: [id] },
    );
  }

  /**
   * Brings in rows from elsewhere — a backup. A row here with the same `key`
   * (the id, unless the collection is one-per-day and keyed by date) is
   * replaced; every other row here stays. Returns how many rows came in.
   */
  merge(raw: readonly unknown[], key: (row: T) => string = (row) => row.id): number {
    const incoming = new Map<string, T>();
    for (const row of raw.map((r) => this.normalize(r))) {
      if (row && !incoming.has(key(row))) incoming.set(key(row), row);
    }
    if (!incoming.size) return 0;

    const put = [...incoming.values()];
    const putIds = new Set(put.map((row) => row.id));
    const replaced = (row: T) => incoming.has(key(row)) || putIds.has(row.id);
    this.commit(newestFirst([...put, ...this.state().filter((row) => !replaced(row))]), {
      put,
      // A row put under the same id is overwritten already; removing it as well would delete the new one.
      remove: this.state()
        .filter((row) => replaced(row) && !putIds.has(row.id))
        .map((row) => row.id),
    });
    return put.length;
  }

  removeWhere(predicate: (row: T) => boolean): number {
    const removed = this.state().filter(predicate);
    if (removed.length) {
      this.commit(
        this.state().filter((row) => !predicate(row)),
        { remove: removed.map((row) => row.id) },
      );
    }
    return removed.length;
  }

  private adopt(raw: readonly unknown[]): void {
    this.state.set(newestFirst(raw.map((row) => this.normalize(row)).filter((row): row is T => row !== null)));
    this.stream.next(this.state());
  }

  private commit(rows: readonly T[], change: RowChange): void {
    this.state.set(rows);
    this.store.write(this.name, rows, change);
    this.stream.next(rows);
  }
}

/** A single persisted value (the profile). */
export class Stored<T> {
  // Not a field initializer: `fallback` is a constructor parameter property,
  // and reading it from one would run before it is assigned.
  private readonly state: WritableSignal<T>;
  readonly value: Signal<T>;

  constructor(
    private readonly name: string,
    private readonly fallback: T,
  ) {
    this.state = signal<T>(this.read());
    this.value = this.state.asReadonly();

    globalThis.addEventListener?.('storage', (event) => {
      if ((event as StorageEvent).key === dbKey(this.name)) this.state.set(this.read());
    });
  }

  set(value: T): void {
    this.state.set(value);
    try {
      localStorage.setItem(dbKey(this.name), JSON.stringify(value));
    } catch (error) {
      console.error(`[fitness] could not persist "${this.name}"`, error);
    }
  }

  private read(): T {
    try {
      const raw = localStorage.getItem(dbKey(this.name));
      return raw === null ? this.fallback : (JSON.parse(raw) as T);
    } catch {
      return this.fallback;
    }
  }
}
