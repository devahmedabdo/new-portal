import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { CacheService } from '@space/core-http';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { DashboardsPage } from './dashboards-page';
import { LookupRow } from './data-access/chart-labels';
import {
  CustomerProfitRow,
  formatRatio,
  marginTone,
  yieldTone,
} from './data-access/dashboards.models';

const bundle = (lang: 'ar' | 'en'): any => (lang === 'ar' ? arBundle : enBundle);

/**
 * The dashboards screen renders, and the presentation rules it owns are right.
 *
 * The arithmetic is deliberately NOT tested here: every ratio arrives computed
 * from the server, and re-deriving one client-side is the mistake this module's
 * comments warn against — a second implementation of the yield rule is how a
 * screen ends up disagreeing with the cost sheet about the same batch.
 *
 * What IS this screen's own is how a null renders, how a bar is scaled, and
 * which tone a figure gets. Those are what is asserted.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** `lines` answers the production-lines lookup; without it the request never does. */
function renderPage(page: Type<unknown>, lines?: LookupRow[]) {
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
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
    ] as any[],
  });
  if (lines) vi.spyOn(TestBed.inject(CacheService), 'get_data').mockReturnValue(of(lines) as any);
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

describe('the dashboards screen renders', () => {
  it('opens', () => {
    expect(renderPage(DashboardsPage)).toBeTruthy();
  });
});

/**
 * `byLine` groups by id and carries no label, and the table printed that id —
 * a 24-character hex string in the one column the row is about. The names come
 * from the production-lines lookup, read when the page opens: they used to be
 * borrowed from the picker, which fetches only when opened.
 */
describe('a production line reads as a name, not an id', () => {
  const page = (lines?: LookupRow[]) => renderPage(DashboardsPage, lines).componentInstance as any;

  it('resolves the name from the lookup without the picker being opened', () => {
    const cmp = page([{ _id: 'L1', label: 'ماكينة 1' }]);
    expect(cmp.lineLabel('L1')).toBe('ماكينة 1');
  });

  it('names the unassigned bucket rather than printing the sentinel', () => {
    const cmp = page();
    // `'unassigned'` is what the server sends when the run's order names no
    // line; it must not reach the screen verbatim.
    expect(cmp.lineLabel('unassigned')).not.toBe('unassigned');
  });

  it('still distinguishes a line the lookup has not loaded', () => {
    const cmp = page();
    const label = cmp.lineLabel('6aa01b3eb65cd1f6720cf8d9');
    // A blank would make two unknown lines look like the same row.
    expect(label).toBeTruthy();
    expect(label.length).toBeLessThan(12);
  });
});

describe('the charts feed <app-chart> a matched shape', () => {
  const page = (lines?: LookupRow[]) => renderPage(DashboardsPage, lines).componentInstance as any;

  it('gives nothing to draw when there are no rows', () => {
    const cmp = page();
    // `null` is the component's "nothing to draw" input; an empty series would
    // render an axis with no bars, which reads as a loading failure.
    expect(cmp.productionChart()).toBeNull();
    expect(cmp.wasteChart()).toBeNull();
    expect(cmp.marginChart()).toBeNull();
  });

  it('labels output by line name and keeps categories and data the same length', () => {
    const cmp = page([{ _id: 'L1', label: 'خط 1' }]);
    cmp.production.set({
      totals: {},
      byLine: [
        { productionLineId: 'L1', produced: 12 },
        { productionLineId: 'unassigned', produced: 3 },
      ],
      byProduct: [],
    });

    const chart = cmp.productionChart();
    expect(chart.categories[0]).toBe('خط 1');
    // A mismatch here is what draws bars against the wrong labels.
    expect(chart.categories.length).toBe(chart.series[0].data.length);
    expect(chart.series[0].data).toEqual([12, 3]);
  });

  it('keeps a negative margin negative — the sign is the point', () => {
    const cmp = page();
    cmp.profitability.set({
      rows: [
        { partnerId: 'P1', code: 'C1', name: 'عميل', margin: -500 },
        { partnerId: 'P2', code: 'C2', name: '', margin: 900 },
      ],
      totals: { unbilledDeliveries: 0 },
    });

    const chart = cmp.marginChart();
    expect(chart.series[0].data).toEqual([-500, 900]);
    // Order is the server's — worst first — and is never re-sorted here.
    expect(chart.categories).toEqual(['عميل', 'C2']);
  });

  it('falls back to the waste code when the name is not localised', () => {
    const cmp = page();
    cmp.waste.set({
      totals: {},
      byType: [{ wasteTypeId: 'W1', code: 'TRIM', name: null, quantity: 40 }],
      byStage: [],
    });

    expect(cmp.wasteChart().categories).toEqual(['TRIM']);
  });
});

describe('how a ratio is written', () => {
  it('renders a 0-1 ratio as a percentage', () => {
    expect(formatRatio(0.962)).toBe('96.2%');
    expect(formatRatio(1)).toBe('100%');
    expect(formatRatio(0)).toBe('0%');
  });

  /**
   * Null is a DASH, never a number.
   *
   * The server returns null for a yield with no output and for a margin with no
   * revenue. Rendering either as `0%` states a fact that was not measured — and
   * on the margin column it would read as a catastrophe where the truth is "the
   * invoice has not been raised yet".
   */
  it('renders null as a dash', () => {
    expect(formatRatio(null)).toBe('—');
    expect(formatRatio(undefined)).toBe('—');
  });
});

describe('the yield bands', () => {
  it('reads 90% and above as healthy for a paper mill', () => {
    expect(yieldTone(0.96)).toBe('success');
    expect(yieldTone(0.9)).toBe('success');
  });

  it('warns below 90 and fails below 80', () => {
    expect(yieldTone(0.85)).toBe('warning');
    expect(yieldTone(0.7)).toBe('error');
  });

  it('reads no output as neutral rather than as a failure', () => {
    expect(yieldTone(null)).toBe('neutral');
  });
});

describe('the margin tone', () => {
  const row = (
    marginPercent: number | null,
    unbilledDeliveries = 0,
  ): Pick<CustomerProfitRow, 'marginPercent' | 'unbilledDeliveries'> => ({
    marginPercent,
    unbilledDeliveries,
  });

  it('is red on a loss and green on a healthy margin', () => {
    expect(marginTone(row(-0.2))).toBe('error');
    expect(marginTone(row(0.25))).toBe('success');
  });

  it('warns on a thin margin', () => {
    expect(marginTone(row(0.05))).toBe('warning');
  });

  /**
   * A NULL margin is neutral, not red.
   *
   * It means there was no revenue to divide by, which on this screen almost
   * always means an unbilled despatch. Colouring it red would report a billing
   * lag as a loss-making customer — and that is a conversation somebody would
   * actually have with a customer on the strength of it.
   */
  it('is neutral when there was no revenue at all', () => {
    expect(marginTone(row(null, 3))).toBe('neutral');
    expect(marginTone(row(null, 0))).toBe('neutral');
  });
});

describe('the dashboards translation keys', () => {
  it('declares the block in both locales', () => {
    expect(bundle('ar').factory?.dashboards).toBeTruthy();
    expect(bundle('en').factory?.dashboards).toBeTruthy();
  });

  /**
   * Half-translated is the failure mode that survives review, because the
   * reviewer reads one language.
   */
  it('declares the same keys in both locales', () => {
    const leaves = (obj: any, prefix = ''): string[] => {
      if (!obj || typeof obj !== 'object') return [prefix];
      return Object.entries(obj).flatMap(([key, value]) =>
        leaves(value, prefix ? `${prefix}.${key}` : key),
      );
    };
    expect(leaves(bundle('ar').factory.dashboards).sort()).toEqual(
      leaves(bundle('en').factory.dashboards).sort(),
    );
  });

  it.each(['ar', 'en'] as const)('names all three tabs in %s', (lang) => {
    const block = bundle(lang).factory.dashboards;
    for (const tab of ['production', 'waste', 'profitability']) {
      expect(block[tab], `missing factory.dashboards.${tab} in ${lang}`).toBeTruthy();
    }
  });

  /**
   * The two hints that carry the screen's most important caveats.
   *
   * `unbilledHint` explains every negative margin, and `costHint` says where the
   * cost came from. A screen missing either presents a figure with no way to
   * interpret it.
   */
  it.each(['ar', 'en'] as const)('explains the caveats in %s', (lang) => {
    const block = bundle(lang).factory.dashboards;
    expect(block.unbilledHint).toBeTruthy();
    expect(block.costHint).toBeTruthy();
    expect(block.yieldHint).toBeTruthy();
    expect(block.recoveredHint).toBeTruthy();
  });
});
