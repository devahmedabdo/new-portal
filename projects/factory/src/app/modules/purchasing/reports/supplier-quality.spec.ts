import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { DatepickerService } from '@space/ui';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { GoodsReceiptsApi, PartnersApi } from '../data-access/purchasing.api';
import { SupplierQualityPage } from './supplier-quality-page';

/**
 * The supplier quality report — the screen that ranks who is worst.
 *
 * The arithmetic here is the whole product of the deduction/rejection split,
 * and every way of getting it wrong is silent: a percentage that reads 0 on an
 * empty range, totals that describe a different set from the rows on screen, a
 * bar drawn against 100 that ranks nothing.
 *
 * The screen also has no render test at all before this one, and it now carries
 * a filter panel, a preset row and a sortable header — three things that fail at
 * render and pass every other check.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const SUPPLIERS = [
  { _id: 'p1', label: 'Yard Co' },
  { _id: 'p2', label: 'Baled Paper Ltd' },
];

/** Two suppliers, and p2 is plainly the worse of them. */
const ROWS = [
  {
    partnerId: 'p1',
    receiptCount: 4,
    received: 80000,
    deducted: 3000,
    rejected: 400,
    accepted: 76600,
    rejectionRate: 0.5,
    value: 240000,
  },
  {
    partnerId: 'p2',
    receiptCount: 2,
    received: 20000,
    deducted: 500,
    rejected: 1200,
    accepted: 18300,
    rejectionRate: 6,
    value: 60000,
  },
];

function render(rows: any[] = ROWS) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PartnersApi, useValue: { suppliers: () => of(SUPPLIERS) } },
      { provide: GoodsReceiptsApi, useValue: { supplierQuality: () => of(rows) } },
    ] as any[],
  });

  const fixture = TestBed.createComponent(SupplierQualityPage);
  fixture.detectChanges();
  return { fixture, page: fixture.componentInstance as any };
}

describe('the supplier quality report renders', () => {
  it('opens with rows and names the suppliers', () => {
    const { fixture } = render();
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Yard Co');
    expect(text).toContain('Baled Paper Ltd');
  });

  it('renders with no rows at all', () => {
    const { fixture } = render([]);
    expect(fixture.nativeElement).toBeTruthy();
  });
});

describe('the report ranks the worst supplier first', () => {
  /**
   * The default order is the point of the screen.
   *
   * Alphabetical or insertion order would put the conversation wherever the
   * database happened to group it, and somebody would export this to find the
   * one row they came for.
   */
  it('sorts by rejection rate, worst first, by default', () => {
    const { page } = render();
    expect(page.sorted()[0].partnerId).toBe('p2');
  });

  it('reverses the same column on a second click', () => {
    const { page } = render();
    page.sortBy('rejectionRate');
    expect(page.sorted()[0].partnerId).toBe('p1');
  });

  /** A figure reads largest-first; a NAME reads A→Z. */
  it('switches direction with the kind of column', () => {
    const { page } = render();

    page.sortBy('value');
    expect(page.descending()).toBe(true);
    expect(page.sorted()[0].partnerId).toBe('p1');

    page.sortBy('name');
    expect(page.descending()).toBe(false);
    expect(page.sorted()[0].partnerId).toBe('p2'); // Baled before Yard
  });

  /**
   * The bar is scaled to the WORST rate on screen, not to 100%.
   *
   * A rejection rate is rarely above a few percent, so a bar drawn against 100
   * is a blank strip on every row and ranks nothing — which is the only thing a
   * bar in a column of percentages is for.
   */
  it('scales the bar against the worst row', () => {
    const { page } = render();

    expect(page.barWidth(ROWS[1])).toBe(100);
    // 0.5 against 6 is ~8%, and never below the 4% floor that keeps it visible.
    expect(page.barWidth(ROWS[0])).toBeLessThan(20);
    expect(page.barWidth(ROWS[0])).toBeGreaterThanOrEqual(4);
  });

  it('draws no bar when nothing was rejected', () => {
    const { page } = render([{ ...ROWS[0], rejected: 0, rejectionRate: 0 }]);
    expect(page.barWidth({ rejectionRate: 0 })).toBe(0);
  });
});

describe('the totals describe what is on screen', () => {
  it('sums every row when nothing is filtered', () => {
    const { page } = render();
    const totals = page.totals();

    expect(totals.received).toBe(100000);
    expect(totals.receiptCount).toBe(6);
    expect(totals.value).toBe(300000);
  });

  /**
   * THE one to get wrong: filtering to one supplier must move the totals.
   *
   * Totals summed over the unfiltered rows would describe the whole period
   * while the table showed one supplier — and somebody comparing a supplier
   * against "the total" would be comparing them against themselves plus
   * everyone else, with nothing on screen saying so.
   */
  it('follows the supplier filter', () => {
    const { page } = render();
    page.filters.patchValue({ partnerId: 'p2' });

    expect(page.rows()).toHaveLength(1);
    expect(page.totals().received).toBe(20000);
    expect(page.totals().rejectionRate).toBe(6);
  });

  /** A range with no receipts must read 0, not NaN. */
  it('reports a zero rate rather than NaN on an empty period', () => {
    const { page } = render([]);
    expect(page.totals().rejectionRate).toBe(0);
    expect(Number.isNaN(page.totals().rejectionRate)).toBe(false);
  });

  /**
   * The share is of the WHOLE period, not of the filtered set.
   *
   * "This supplier is 20% of what we took in" is the sentence it exists for,
   * and against the filtered set it would read 100% for every supplier the
   * moment somebody picked one.
   */
  it('keeps the share against the whole period', () => {
    const { page } = render();
    expect(Math.round(page.shareOf(ROWS[1]))).toBe(20);

    page.filters.patchValue({ partnerId: 'p2' });
    expect(Math.round(page.shareOf(ROWS[1]))).toBe(20);
  });
});
describe('the period is one range, with this report\'s own list', () => {
  /**
   * THE wiring that fails silently.
   *
   * `DatepickerService` is `providedIn: 'root'` and reads `DATEPICKER_CONFIG`
   * once, at construction — so providing the config without also providing the
   * SERVICE at page level would be read by a singleton that already exists and
   * ignored, and the picker would quietly show the shipped day-scale list.
   * Nothing errors; the wrong ranges simply appear.
   */
  it('gives the picker the report\'s ranges, not the shipped ones', () => {
    const { fixture } = render();
    const ranges = fixture.debugElement.injector
      .get(DatepickerService)
      .ranges() as { label: { en: string }; from: Date; to: Date }[];

    const labels = ranges.map((r) => r.label.en);
    expect(labels).toContain('This month');
    expect(labels).toContain('This year');
    // The shipped list is day-scale and is what this replaces.
    expect(labels).not.toContain('Yesterday');
    expect(labels).not.toContain('Last 7 Days');
  });

  /**
   * Day 0 of the next month IS the last day of this one.
   *
   * The arithmetic that was in a preset handler and is now in a const — the
   * same trap either way: "last month" ending on the 1st of this one silently
   * includes a day that belongs to the next period.
   */
  it('ends last month on its last day', () => {
    const { fixture } = render();
    const ranges = fixture.debugElement.injector
      .get(DatepickerService)
      .ranges() as { label: { en: string }; from: Date; to: Date }[];

    const lastMonth = ranges.find((r) => r.label.en === 'Last month')!;
    const now = new Date();

    expect(lastMonth.from.getDate()).toBe(1);
    expect(lastMonth.from.getMonth()).toBe(new Date(now.getFullYear(), now.getMonth() - 1, 1).getMonth());
    // The last day of the previous month, whatever length it is.
    expect(lastMonth.to.getDate()).toBe(new Date(now.getFullYear(), now.getMonth(), 0).getDate());
  });

  /** The whole period is ONE control, so it cannot be half-set. */
  it('counts a range as one filter, not two', () => {
    const { page } = render();
    expect(page.applied()).toBe(0);

    page.filters.patchValue({ range: { from: '2026-09-01', to: '2026-09-30' } });
    expect(page.applied()).toBe(1);

    page.filters.patchValue({ partnerId: 'p1' });
    expect(page.applied()).toBe(2);
  });

  /**
   * Cleared to `null`, never to `{ from: '', to: '' }`.
   *
   * The picker reads a falsy value as "no range" and an object of empty
   * strings as two dates — `new Date('')` is an Invalid Date, which throws
   * `NG02100` in the `DatePipe` the moment the trigger renders and takes the
   * whole screen with it.
   */
  it('clears the range to null', () => {
    const { page } = render();
    page.filters.patchValue({ range: { from: '2026-09-01', to: '2026-09-30' } });

    page.reset();

    expect(page.filters.getRawValue().range).toBeNull();
    expect(page.applied()).toBe(0);
  });

  it('puts the period on the printout', () => {
    const { page } = render();
    expect(page.printedRange()).toBe('');

    page.filters.patchValue({ range: { from: '2026-09-01', to: '2026-09-30' } });
    expect(page.printedRange()).toBe('2026-09-01 → 2026-09-30');
  });
});
