import { DecimalPipe } from '@angular/common';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { Chart } from './chart';
import { ChartData, ChartKind, foldTail, hasData } from './chart.models';

/**
 * The chart renders for every kind, with data and without.
 *
 * The `null` half is the one that earns its place: a fresh installation has no
 * production runs, no waste and no expenses, so **the empty branch is what the
 * first user actually sees**. It is also where an unguarded nested read throws,
 * and a chart that throws while rendering takes its whole page down.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(inputs: Record<string, unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: {
          availableLangs: ['ar', 'en'],
          defaultLang: 'ar',
          reRenderOnLangChange: false,
        },
        loader: EchoLoader,
      }),
      DecimalPipe,
    ] as never[],
  });
  const fixture = TestBed.createComponent(Chart);
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  fixture.detectChanges();
  return fixture;
}

const KINDS: ChartKind[] = ['bar', 'column', 'donut'];

const DATA: ChartData = {
  categories: ['Line A', 'Line B', 'Line C'],
  series: [{ name: 'Output', data: [120, 80, 40] }],
};

describe('every chart kind renders', () => {
  for (const kind of KINDS) {
    it(`renders a ${kind} with data`, () => {
      expect(render({ kind, data: DATA, title: 'x' })).toBeTruthy();
    });

    it(`renders a ${kind} with NO data, without throwing`, () => {
      // What a fresh installation shows.
      expect(render({ kind, data: null, title: 'x' })).toBeTruthy();
    });

    it(`renders a ${kind} while loading`, () => {
      expect(render({ kind, data: null, loading: true, title: 'x' })).toBeTruthy();
    });
  }

  it('renders a multi-series chart — the legend path', () => {
    expect(
      render({
        kind: 'column',
        stacked: true,
        palette: ['success', 'error'],
        data: {
          categories: ['Item A', 'Item B'],
          series: [
            { name: 'Accepted', data: [90, 70] },
            { name: 'Rejected', data: [10, 30] },
          ],
        },
      }),
    ).toBeTruthy();
  });

  it('survives a series whose data is empty', () => {
    // A server that answered with the right shape and no rows.
    expect(
      render({ data: { categories: [], series: [{ name: 'x', data: [] }] } }),
    ).toBeTruthy();
  });
});

describe('hasData decides whether there is anything to draw', () => {
  it('is false for null and for empty categories', () => {
    expect(hasData(null)).toBe(false);
    expect(hasData({ categories: [], series: [] })).toBe(false);
    expect(hasData({ categories: ['a'], series: [] })).toBe(false);
  });

  it('is TRUE for an all-zero series', () => {
    /*
     * Zero is an answer. "No stock in any warehouse" is a fact worth drawing,
     * and treating it as absent would show an empty state that says the data
     * failed to arrive.
     */
    expect(hasData({ categories: ['a', 'b'], series: [{ name: 's', data: [0, 0] }] })).toBe(true);
  });
});

describe('foldTail keeps a chart summing to its table', () => {
  const wide: ChartData = {
    categories: ['a', 'b', 'c', 'd', 'e'],
    series: [{ name: 's', data: [10, 8, 6, 4, 2] }],
  };

  it('leaves a short list alone, by identity', () => {
    // Same object back — a new one would change the input identity and force
    // ApexCharts to tear the whole SVG down and rebuild it.
    expect(foldTail(wide, 10, 'Other')).toBe(wide);
  });

  it('folds the tail into one bucket rather than dropping it', () => {
    const folded = foldTail(wide, 3, 'Other');
    expect(folded.categories).toEqual(['a', 'b', 'c', 'Other']);
    // 4 + 2 — the remainder is kept, so the chart still totals 30 like the
    // table beside it. A plain `.slice(0, 3)` would quietly report 24.
    expect(folded.series[0].data).toEqual([10, 8, 6, 6]);
  });

  it('preserves the total exactly', () => {
    const before = wide.series[0].data.reduce((a, b) => a + b, 0);
    const after = foldTail(wide, 2, 'Other').series[0].data.reduce((a, b) => a + b, 0);
    expect(after).toBe(before);
  });

  it('does NOT re-sort', () => {
    /*
     * A downtime Pareto arrives worst-first from the server, and that ordering
     * is the entire point of that chart. Re-sorting here would destroy it on
     * every screen at once.
     */
    const unsorted: ChartData = {
      categories: ['small', 'big'],
      series: [{ name: 's', data: [1, 99] }],
    };
    expect(foldTail(unsorted, 10, 'Other').categories).toEqual(['small', 'big']);
  });

  it('folds every series of a multi-series chart consistently', () => {
    const multi: ChartData = {
      categories: ['a', 'b', 'c'],
      series: [
        { name: 'x', data: [5, 3, 2] },
        { name: 'y', data: [1, 1, 1] },
      ],
    };
    const folded = foldTail(multi, 1, 'Other');
    // Both series keep the same category count, or the bars stop lining up.
    expect(folded.series[0].data).toEqual([5, 5]);
    expect(folded.series[1].data).toEqual([1, 2]);
    expect(folded.categories.length).toBe(folded.series[0].data.length);
  });
});
