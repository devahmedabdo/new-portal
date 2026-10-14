import { Injectable, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { legacyRowsToMove } from './indexed-db';
import { Collection, dbKey, Identified, newestFirst, ROW_STORE, RowChange, RowStore } from './local-db';

interface Row extends Identified {
  label: string;
  createdAt: string;
}

/** Records what the collection asked it to save — the contract IndexedDB's row-by-row writes rest on. */
class RecordingStore implements RowStore {
  writes: { name: string; rows: readonly Identified[]; change: RowChange }[] = [];
  watchers: ((rows: unknown[]) => void)[] = [];
  constructor(private readonly saved: Record<string, unknown[]> = {}) {}
  read(name: string) {
    return this.saved[name] ?? null;
  }
  write(name: string, rows: readonly Identified[], change: RowChange) {
    this.writes.push({ name, rows, change });
  }
  watch(_name: string, changed: (rows: unknown[]) => void) {
    this.watchers.push(changed);
  }
}

@Injectable({ providedIn: 'root' })
class RowsHolder {
  readonly rows = new Collection<Row>('things');
}

const row = (id: string, createdAt = ''): Row => ({ id, label: id, createdAt });

function withStore(store?: RowStore) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), ...(store ? [{ provide: ROW_STORE, useValue: store }] : [])],
  });
  return TestBed.inject(RowsHolder).rows;
}

beforeEach(() => localStorage.clear());

describe('a collection', () => {
  it('reports exactly the rows each change touched', () => {
    const store = new RecordingStore({ things: [row('a', '2026-01-01')] });
    const things = withStore(store);

    things.insert(row('b', '2026-02-01'));
    things.update('a', { label: 'A' });
    things.update('missing', { label: 'x' });
    things.remove('b');
    things.remove('missing');
    things.insert(row('c'));
    things.insert(row('d'));
    things.removeWhere((r) => r.id === 'c' || r.id === 'd');
    things.replaceAll([row('z')]);

    expect(store.writes.map((w) => w.change)).toEqual([
      { put: [row('b', '2026-02-01')] },
      { put: [{ ...row('a', '2026-01-01'), label: 'A' }] },
      { remove: ['b'] },
      { put: [row('c')] },
      { put: [row('d')] },
      { remove: ['d', 'c'] },
      'all',
    ]);
    // A no-op writes nothing: updating or removing an id that is not there.
    expect(store.writes).toHaveLength(7);
    expect(things.rows().map((r) => r.id)).toEqual(['z']);
  });

  it('loads newest first, whatever order the store gives them back in', () => {
    const things = withStore(new RecordingStore({ things: [row('old', '2026-01-01'), row('new', '2026-03-01'), row('mid', '2026-02-01')] }));
    expect(things.rows().map((r) => r.id)).toEqual(['new', 'mid', 'old']);
  });

  it("adopts another tab's rows", () => {
    const store = new RecordingStore();
    const things = withStore(store);
    store.watchers.forEach((changed) => changed([row('from-the-other-tab')]));
    expect(things.rows().map((r) => r.id)).toEqual(['from-the-other-tab']);
  });

  it('keeps using localStorage when the app provides no other store — as every spec does', () => {
    const things = withStore();
    things.insert(row('a'));
    expect(JSON.parse(localStorage.getItem(dbKey('things')) ?? '[]')).toEqual([row('a')]);
  });
});

describe('moving an older version’s data', () => {
  it('moves the rows IndexedDB does not have yet, and only rows', () => {
    const moved = legacyRowsToMove([row('a')], [row('a'), row('b'), null, { label: 'no id' }, 42]);
    expect(moved.map((r) => r.id)).toEqual(['b']);
  });

  it('moves nothing from a value that is not a collection', () => {
    expect(legacyRowsToMove([], { name: 'a profile' })).toEqual([]);
    expect(legacyRowsToMove([], 'an AI key')).toEqual([]);
  });

  it('orders rows without a date after the dated ones, keeping their order', () => {
    expect(newestFirst([row('x'), row('d', '2026-01-01'), row('y')]).map((r) => r.id)).toEqual(['d', 'x', 'y']);
  });
});
