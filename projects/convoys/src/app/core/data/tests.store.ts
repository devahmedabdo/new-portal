/**
 * The price list: what the lab can run, what it charges, and the team's cut.
 */
import { Injectable, computed } from '@angular/core';

import { Collection, newId, nowIso } from './local-db';
import { LabTest } from './models';
import { toNumber } from './money';

/** Anything that has ever been stored (or imported) as a price-list row. */
function normalizeTest(raw: unknown): LabTest | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const code = String(row['code'] ?? '').trim();
  const name = String(row['name'] ?? '').trim();
  if (!code && !name) return null;

  const price = toNumber(row['price']);
  return {
    id: String(row['id'] ?? newId()),
    code,
    name,
    price,
    // The legacy list left `team` undefined on most rows, and a share bigger
    // than the price would hand the team more than the patient paid.
    team: Math.min(Math.max(toNumber(row['team']), 0), price),
    category: String(row['category'] ?? ''),
    active: row['active'] === undefined ? true : !!row['active'],
    createdAt: String(row['createdAt'] ?? nowIso()),
    updatedAt: String(row['updatedAt'] ?? nowIso()),
  };
}

export interface TestPayload {
  code: string;
  name: string;
  price: number;
  team: number;
  category: string;
  active: boolean;
}

@Injectable({ providedIn: 'root' })
export class TestsStore {
  private readonly collection = new Collection<LabTest>('tests', normalizeTest);

  readonly all = this.collection.rows;
  readonly changes$ = this.collection.changes$;

  /** What registration offers — retired tests stay in history but not here. */
  readonly active = computed(() => this.all().filter((test) => test.active));

  readonly count = computed(() => this.all().length);

  byId(id: string): LabTest | undefined {
    return this.collection.byId(id);
  }

  byCode(code: string): LabTest | undefined {
    const wanted = code.trim().toLowerCase();
    return this.all().find((test) => test.code.toLowerCase() === wanted);
  }

  /** True when another row already holds this code — codes are the lab's key. */
  codeTaken(code: string, exceptId?: string): boolean {
    const wanted = code.trim().toLowerCase();
    return this.all().some(
      (test) => test.id !== exceptId && test.code.toLowerCase() === wanted,
    );
  }

  create(payload: TestPayload): LabTest {
    const now = nowIso();
    return this.collection.insert({
      id: newId(),
      ...this.clean(payload),
      createdAt: now,
      updatedAt: now,
    });
  }

  update(id: string, payload: TestPayload): LabTest | undefined {
    return this.collection.update(id, { ...this.clean(payload), updatedAt: nowIso() });
  }

  setActive(id: string, active: boolean): void {
    this.collection.update(id, { active, updatedAt: nowIso() });
  }

  remove(id: string): void {
    this.collection.remove(id);
  }

  replaceAll(tests: readonly LabTest[]): void {
    this.collection.replaceAll(tests);
  }

  /**
   * Merge the shipped catalogue in, skipping codes that already exist so a
   * lab that has re-priced a test does not get its work overwritten.
   * Returns how many rows were actually added.
   */
  async seedDefaults(): Promise<number> {
    const { SEED_TESTS } = await import('./seed-tests');
    const existing = new Set(this.all().map((test) => test.code.toLowerCase()));
    const now = nowIso();

    const added: LabTest[] = SEED_TESTS.filter(
      (seed) => !existing.has(seed.code.toLowerCase()),
    ).map((seed) => ({
      id: newId(),
      code: seed.code,
      name: seed.name,
      price: seed.price,
      team: 0,
      category: '',
      active: true,
      createdAt: now,
      updatedAt: now,
    }));

    if (added.length) this.collection.replaceAll([...this.all(), ...added]);
    return added.length;
  }

  /** Import rows from a file (a backup, or the old app's `priceList` export). */
  importRows(raw: unknown): number {
    if (!Array.isArray(raw)) return 0;
    const rows = raw
      .map((row) => normalizeTest(row))
      .filter((row): row is LabTest => row !== null);
    if (!rows.length) return 0;

    // Imported rows win on a code clash: the file is the newer statement of
    // what the lab charges.
    const byCode = new Map(rows.map((row) => [row.code.toLowerCase(), row]));
    const kept = this.all().filter((test) => !byCode.has(test.code.toLowerCase()));
    this.collection.replaceAll([...kept, ...rows]);
    return rows.length;
  }

  private clean(payload: TestPayload): Omit<LabTest, 'id' | 'createdAt' | 'updatedAt'> {
    const price = Math.max(toNumber(payload.price), 0);
    return {
      code: payload.code.trim(),
      name: payload.name.trim(),
      price,
      team: Math.min(Math.max(toNumber(payload.team), 0), price),
      category: payload.category.trim(),
      active: payload.active,
    };
  }
}
