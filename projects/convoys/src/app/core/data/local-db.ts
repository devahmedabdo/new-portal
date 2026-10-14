/**
 * The storage layer: signal-backed collections over `localStorage`.
 *
 * Convoys has no backend. `Collection<T>` is what a repository would normally
 * wrap an HTTP client for — it holds the rows in a signal, writes through to
 * storage on every mutation, and publishes a stream the list screens fetch
 * from, so a table re-renders the moment a modal saves without anybody calling
 * a reload.
 *
 * It also listens for the `storage` event. Two tabs open on the same convoy is
 * the normal case in a field lab (registration on one screen, the lab worklist
 * on another), and without this the second tab would keep showing the state it
 * loaded with, then overwrite the first tab's work on its next save.
 */
import { Signal, WritableSignal, signal } from '@angular/core';
import { Observable, ReplaySubject } from 'rxjs';

/** Everything is stored under this prefix; the version is a migration hook. */
export const DB_PREFIX = 'convoys.v1';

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

/**
 * One persisted array of records.
 *
 * `rows` is the read side (a signal, so templates and `computed` track it) and
 * `changes$` is the same thing for the list screens, which need an observable
 * to hand to `provideDataTable`. Both are fed by the same private state.
 */
export class Collection<T extends Identified> {
  private readonly state = signal<readonly T[]>([]);
  private readonly stream = new ReplaySubject<readonly T[]>(1);

  /** The rows, newest write wins. Never mutated in place. */
  readonly rows: Signal<readonly T[]> = this.state.asReadonly();

  /** Emits the current rows immediately, then again after every change. */
  readonly changes$: Observable<readonly T[]> = this.stream.asObservable();

  constructor(
    private readonly name: string,
    /** Repairs rows written by an older version (or by a hand-edited backup). */
    private readonly normalize: (row: unknown) => T | null = (row) => row as T,
  ) {
    this.state.set(this.read());
    this.stream.next(this.state());

    // Another tab wrote this collection — adopt its rows rather than ours.
    globalThis.addEventListener?.('storage', (event) => {
      if ((event as StorageEvent).key !== dbKey(this.name)) return;
      this.state.set(this.read());
      this.stream.next(this.state());
    });
  }

  byId(id: string): T | undefined {
    return this.state().find((row) => row.id === id);
  }

  /** Replace the whole collection — used by restore and by seeding. */
  replaceAll(rows: readonly T[]): void {
    this.commit(rows);
  }

  insert(row: T): T {
    this.commit([row, ...this.state()]);
    return row;
  }

  /** Merge a patch into one row. A missing id is a no-op, not a throw. */
  update(id: string, patch: Partial<T>): T | undefined {
    let updated: T | undefined;
    this.commit(
      this.state().map((row) => {
        if (row.id !== id) return row;
        updated = { ...row, ...patch };
        return updated;
      }),
    );
    return updated;
  }

  remove(id: string): void {
    this.commit(this.state().filter((row) => row.id !== id));
  }

  removeWhere(predicate: (row: T) => boolean): number {
    const kept = this.state().filter((row) => !predicate(row));
    const removed = this.state().length - kept.length;
    if (removed) this.commit(kept);
    return removed;
  }

  private commit(rows: readonly T[]): void {
    this.state.set(rows);
    this.write(rows);
    this.stream.next(rows);
  }

  private read(): readonly T[] {
    try {
      const raw = localStorage.getItem(dbKey(this.name));
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((row) => this.normalize(row))
        .filter((row): row is T => row !== null);
    } catch {
      // A corrupt entry must not take the app down on boot — a lab with a
      // broken backup still needs to register the patient in front of them.
      return [];
    }
  }

  private write(rows: readonly T[]): void {
    try {
      localStorage.setItem(dbKey(this.name), JSON.stringify(rows));
    } catch (error) {
      // Quota is the only realistic failure, and losing the write silently
      // would be worse than a console line the user can be asked about.
      console.error(`[convoys] could not persist "${this.name}"`, error);
    }
  }
}

/** A single persisted value (settings, the active convoy, the code counter). */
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
      console.error(`[convoys] could not persist "${this.name}"`, error);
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
