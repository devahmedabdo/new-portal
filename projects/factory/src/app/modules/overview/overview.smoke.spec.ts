import { provideZonelessChangeDetection } from '@angular/core';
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
import { LangService } from '@space/core-translate';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { OverviewPage } from './overview-page';

const bundle = (lang: 'ar' | 'en'): any => (lang === 'ar' ? arBundle : enBundle);

/**
 * The landing page renders, and every tile it declares has a label.
 *
 * This is the first screen anybody sees after signing in, so it is the screen
 * whose failure is most visible — and it had no render test at all until the
 * dashboards phase rewrote its tile list.
 *
 * It fetches its counts in the constructor — once, from
 * `GET /dashboards/overview`; it used to be eight list calls read for their
 * totals. Under `provideHttpClientTesting` the request never answers, so the
 * tiles stay empty, which is exactly the state to assert against: the page must
 * render before its data arrives, because on a real network it always does.
 *
 * That assertion survived the eight-to-one collapse untouched, which is the
 * point of writing it against the OUTCOME — a page that renders with nothing —
 * rather than against how many requests were in flight.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** `lines` answers the production-lines lookup; without it the request never does. */
function renderOverview(lines?: { _id: string; label: string }[]) {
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
  const fixture = TestBed.createComponent(OverviewPage);
  fixture.detectChanges();
  return fixture;
}

describe('the overview page renders', () => {
  it('opens before any of its counts have answered', () => {
    expect(renderOverview()).toBeTruthy();
  });
});

describe('the overview tile labels', () => {
  /**
   * Every tile the page can render, and the key it renders through.
   *
   * A tile whose `labelKey` has no translation shows the raw key on the first
   * screen after login — and because each tile is permission-gated, the missing
   * one may only appear for a role nobody tested with.
   */
  const TILE_KEYS = [
    'machinesDown',
    'pendingQc',
    'runningOrders',
    'expectedDeliveries',
    'items',
    'warehouses',
    'users',
    'roles',
  ];

  it.each(['ar', 'en'] as const)('labels every tile in %s', (lang) => {
    const labels = bundle(lang).factory?.overview ?? {};
    const missing = TILE_KEYS.filter((key) => !labels[key]);
    expect(missing, `missing factory.overview.* in ${lang}`).toEqual([]);
  });

  it('labels them identically in both locales', () => {
    const ar = Object.keys(bundle('ar').factory.overview).sort();
    const en = Object.keys(bundle('en').factory.overview).sort();
    expect(ar).toEqual(en);
  });
});

/**
 * The two charts drew a line's ID under its column and `[object Object]` beside
 * every waste bar: the endpoint sends a line as its id and a waste type as its
 * stored `{ ar, en }` name, and `<app-chart>` stringifies whatever it is handed.
 */
describe('the overview charts print names', () => {
  const block = (categories: unknown[], data: number[], name: string) => ({
    kind: 'bar',
    categories,
    series: [{ name, data }],
    unit: 'number',
    truncated: false,
  });

  it('names each production line from the lookup', () => {
    const cmp = renderOverview([{ _id: '6a9ebab3a7fa7fe701fbf13e', label: 'خط إنتاج الورق 1' }])
      .componentInstance as any;
    cmp.productionBlock.set(block(['6a9ebab3a7fa7fe701fbf13e', 'unassigned'], [312300, 40], 'produced'));

    const chart = cmp.productionChart();
    expect(chart.categories[0]).toBe('خط إنتاج الورق 1');
    expect(chart.categories[1]).not.toBe('unassigned');
    // The server's series name is a key, not copy.
    expect(chart.series[0].name).not.toBe('produced');
    expect(chart.series[0].data).toEqual([312300, 40]);
  });

  it('localizes each waste type, keeping the server order', () => {
    const fixture = renderOverview();
    const cmp = fixture.componentInstance as any;
    cmp.wasteBlock.set(
      block([{ ar: 'هالك قابل للاسترجاع', en: 'Recoverable broke' }, 'TRIM'], [13615.8, 1143], 'quantity'),
    );

    const lang = TestBed.inject(LangService).lang();
    const name = lang === 'ar' ? 'هالك قابل للاسترجاع' : 'Recoverable broke';
    expect(cmp.wasteChart().categories).toEqual([name, 'TRIM']);
    expect(cmp.wasteChart().series[0].data).toEqual([13615.8, 1143]);
  });

  it('draws nothing until the overview answers', () => {
    const cmp = renderOverview().componentInstance as any;
    expect(cmp.productionChart()).toBeNull();
    expect(cmp.wasteChart()).toBeNull();
  });
});
