import { Injectable, inject } from '@angular/core';
import { CacheService } from '@space/core-http';
import { ClinicalQuestionKey } from '@lab-shared/catalogue';
import { EMPTY, Observable, catchError, concat, forkJoin, map, of, switchMap, tap } from 'rxjs';

import { SampleType } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { TenantService } from '../../../core/tenant/tenant.service';
import { TestDefinitionsApi } from '../../test-catalog/data-access/test-catalog.api';
import { TestDefinitionRow } from '../../test-catalog/data-access/test-catalog.models';

/**
 * The name the picker's catalogue is kept under in the shared `CacheService`.
 *
 * Registered in `app.config.ts` against `test-definitions`, and that is what
 * empties it: `cacheInvalidationInterceptor` drops every entry whose url
 * shares a segment with a successful write, so adding, editing, deleting or
 * restoring a test in this tab — or importing the platform catalogue — throws
 * the kept list away, and the next picker reads the catalogue again.
 */
export const TEST_PICKER_CACHE = 'test-picker';

/** The server's cap on `limit`: the catalogue arrives in pages of this size. */
const PAGE = 100;

/** One test as the picker shows it. */
export interface PickerTest {
  _id: ObjectId;
  name: string;
  code: string;
  /** The tube label's abbreviation (CBC, CR, FBS) — searched as the code is. */
  shortName?: string;
  sampleType: SampleType;
  turnaroundTime?: number;
  /** What the category chips narrow by — here, not on the server. */
  category?: ObjectId | null;
  /** What the visit form asks at reception when this test is picked. */
  clinicalQuestions?: ClinicalQuestionKey[];
}

/** The catalogue as kept: its tests, and the stamp they were read under. */
interface Kept {
  stamp: string;
  tests: PickerTest[];
}

interface Stamp {
  stamp: string;
  total: number;
}

/**
 * Every ACTIVE test of the laboratory, read once and kept, so the picker
 * searches in memory as reception types instead of asking the server per
 * keystroke.
 *
 * Kept lists go stale two ways, and each has its own answer:
 *
 * - **A write in this tab** empties the cache at once (see `TEST_PICKER_CACHE`).
 * - **A write by anybody else** is caught by a one-row check each time a picker
 *   opens: the number of active tests and the time the newest of them changed.
 *   Any write moves one or the other — a test added, edited, restored or
 *   switched back on becomes the newest; one deleted or switched off leaves
 *   the count — so an unchanged stamp means an unchanged catalogue.
 *
 * The kept list is shown while that check is out, and replaced only if it
 * fails: the picker opens on a full list straight away.
 */
@Injectable({ providedIn: 'root' })
export class PickerCatalogue {
  private readonly api = inject(TestDefinitionsApi);
  private readonly cache = inject(CacheService);
  private readonly tenant = inject(TenantService);

  /**
   * The kept tests at once when there are any, then the current ones — only
   * when the catalogue has moved since. A failed check leaves the kept list
   * as it is; with nothing kept, the failure is the caller's to show.
   */
  tests(): Observable<PickerTest[]> {
    // Per laboratory: signing out does not reload the page, and the next
    // laboratory signed in on this tab must never be offered the last one's tests.
    const lab = this.tenant.serviceCode() ?? '';
    const kept = this.cache.peek<Kept>(TEST_PICKER_CACHE, lab);

    const current = this.stamp().pipe(
      switchMap((now) => (kept?.stamp === now.stamp ? EMPTY : this.load(now))),
      tap((fresh) => this.cache.set(TEST_PICKER_CACHE, fresh, lab)),
      map((fresh) => fresh.tests),
    );
    if (!kept) return current;
    return concat(of(kept.tests), current.pipe(catchError(() => EMPTY)));
  }

  /** One row, newest change first: the count and that row's `updatedAt`. */
  private stamp(): Observable<Stamp> {
    return this.api
      .list({ limit: 1, sort: { key: 'updatedAt', type: 'desc' }, columns: { status: 'active' } })
      .pipe(
        map((page) => {
          const items = page.items ?? [];
          const total =
            page.pagination && 'total' in page.pagination ? page.pagination.total : items.length;
          return { total, stamp: `${total}|${items[0]?.updatedAt ?? ''}` };
        }),
      );
  }

  /**
   * Every page at once — the stamp's count says how many there are — in the
   * server's own order, by code.
   */
  private load(now: Stamp): Observable<Kept> {
    const pages = Math.max(1, Math.ceil(now.total / PAGE));
    return forkJoin(
      Array.from({ length: pages }, (_, index) =>
        this.api.list({ page: index + 1, limit: PAGE, columns: { status: 'active' } }),
      ),
    ).pipe(
      map((answers) => {
        // A test added while the pages are read pushes a row onto the next
        // page as well; it is kept once. One removed meanwhile can drop a row
        // between two pages — and moves the stamp, so the next check reloads.
        const tests = new Map<ObjectId, PickerTest>();
        for (const answer of answers) {
          for (const row of answer.items ?? []) {
            if (!tests.has(row._id)) tests.set(row._id, toPickerTest(row));
          }
        }
        return { stamp: now.stamp, tests: [...tests.values()] };
      }),
    );
  }
}

function toPickerTest(row: TestDefinitionRow): PickerTest {
  return {
    _id: row._id,
    name: row.name,
    code: row.code,
    ...(row.shortName ? { shortName: row.shortName } : {}),
    sampleType: row.sampleType,
    turnaroundTime: row.turnaroundTime,
    // Populated by the list (`name code order`), an id when it is not.
    category: typeof row.category === 'object' ? (row.category?._id ?? null) : (row.category ?? null),
    clinicalQuestions: row.clinicalQuestions ?? [],
  };
}
