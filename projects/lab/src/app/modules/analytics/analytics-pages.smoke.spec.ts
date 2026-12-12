import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ExportRenderer } from '@space/core-export';
import { PermissionsService } from '@space/core-permissions';
import { Datepicker, providePageHead } from '@space/ui';
import { By } from '@angular/platform-browser';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PERM } from '../../core/permissions/perm-keys';
import { ANALYTICS_REPORTS, ReportColumn, ReportDefinition, ReportGrouping } from './analytics-catalog';
import { AnalyticsHubPage } from './analytics-hub-page';
import { AnalyticsReportPage } from './analytics-report-page';
import { AnalyticsReport, AnalyticsRow } from './data-access/analytics.models';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ALL = new Set<string>(ANALYTICS_REPORTS.flatMap((report) => report.permissions).concat(PERM.analyticsExport));

function configure(granted: Set<string> = ALL) {
  const exporter = { render: vi.fn(async () => undefined) };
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
      ...providePageHead(),
      provideRouter([
        { path: 'analytics', component: AnalyticsHubPage },
        ...ANALYTICS_REPORTS.map((report) => ({
          path: `analytics/${report.key}`,
          component: AnalyticsReportPage,
          data: { analyticsReport: report.key },
        })),
      ]),
      // Branches stay off: the branch picker reads a server lookup this spec has no cache for.
      { provide: PermissionsService, useValue: { has: (key: string) => key !== PERM.branchesView && granted.has(key) } },
      { provide: ExportRenderer, useValue: exporter },
    ] as never[],
  });
  return { exporter };
}

/** A value a column of `kind` could hold. */
function sample(column: ReportColumn, index: number): unknown {
  switch (column.kind) {
    case 'count':
      return 3 + index;
    case 'money':
      return 150.5 * (index + 1);
    case 'ratio':
      return 0.25;
    case 'rate':
      return 3;
    case 'hours':
    case 'minutes':
    case 'days':
    case 'years':
      return 2.5;
    case 'date':
    case 'datetime':
      return '2026-10-01T09:00:00.000Z';
    case 'enum':
      return ({
        'lis.paymentMethod.': 'cash',
        'lis.analytics.ageBands.': '18-39',
        'lis.gender.': 'female',
        'lis.analytics.kinds.': 'visit',
        'lis.flag.': 'critical_high',
        'lis.alert.': 'acknowledged',
        'lis.analytics.stages.': 'inLab',
      } as Record<string, string>)[column.enumPrefix ?? ''];
    default:
      return `text ${index}`;
  }
}

/** Sets a dotted path on a row. */
function put(row: AnalyticsRow, path: string, value: unknown): void {
  const parts = path.split('.');
  let node: Record<string, unknown> = row;
  for (const part of parts.slice(0, -1)) node = (node[part] ??= { _id: `id-${part}` }) as Record<string, unknown>;
  node[parts[parts.length - 1]] = value;
}

const KEYS = ['2026-09-29', '2026-09-30', '2026-10-01'];

/** A report as the server would answer it: rows shaped by the catalogue's own columns, and a 'none' row. */
function answer(definition: ReportDefinition, grouping: ReportGrouping, money = true): AnalyticsReport {
  const periodRows = grouping.columns[0].kind === 'bucket';
  const keys = periodRows ? KEYS : ['r1', 'r2', ...(grouping.noneKey ? ['none'] : [])];
  const rows = keys.map((key, index) => {
    const row: AnalyticsRow = { key, label: key === 'none' ? null : { ar: `صف ${index}`, en: `Row ${index}` } };
    for (const column of grouping.columns) {
      if (column.kind === 'label' || column.kind === 'bucket' || column.kind === 'share') continue;
      if (column.money && !money) continue;
      put(row, column.key, column.key === 'key' ? (sample(column, index) as string) : sample(column, index));
    }
    if (!periodRows && grouping.columns[0].key === 'key') row.key = (sample(grouping.columns[0], index) as string) + index;
    return row;
  });
  const totals: Record<string, number> = {};
  for (const kpi of definition.kpis) totals[kpi.key] = 42;
  for (const column of grouping.columns) {
    if (!column.money || money) totals[column.key] = 42;
  }
  if (!money) for (const key of ['billed', 'commission', 'revenue', 'collected', 'visitsValue', 'amount']) delete totals[key];
  return {
    report: definition.key,
    period: { from: '2026-09-28T21:00:00.000Z', to: '2026-10-01T21:00:00.000Z', tz: 'Africa/Cairo', bucket: 'day', keys: KEYS },
    branch: null,
    scope: 'tenant',
    groupBy: grouping.key,
    money,
    totals,
    rows,
    truncated: false,
  };
}

async function open(
  definition: ReportDefinition,
  query = '',
  options: { money?: boolean; granted?: Set<string>; extra?: Partial<AnalyticsReport> } = {},
) {
  const { exporter } = configure(options.granted);
  const harness = await RouterTestingHarness.create(`/analytics/${definition.key}${query}`);
  const http = TestBed.inject(HttpTestingController);
  const flush = async () => {
    const requests: TestRequest[] = http.match((req) => req.url.includes(`analytics/${definition.key}?`));
    for (const request of requests) {
      const groupBy = new URL(request.request.url, 'http://x').searchParams.get('groupBy');
      const grouping = definition.groupings.find((candidate) => candidate.key === groupBy)!;
      request.flush({ ...answer(definition, grouping, options.money ?? true), ...options.extra });
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
    return requests;
  };
  const sent = await flush();
  return { harness, http, flush, sent, exporter, host: harness.routeNativeElement as HTMLElement, page: harness.routeDebugElement!.componentInstance as any };
}

const CASES = ANALYTICS_REPORTS.flatMap((definition) =>
  definition.groupings.map((grouping) => [definition.key, grouping.key, definition, grouping] as const),
);

describe('the reports', () => {
  it.each(CASES)('%s by %s renders its figures, its table and its totals', async (_key, groupBy, definition, grouping) => {
    const { host, sent } = await open(definition, `?groupBy=${groupBy}`);
    expect(sent).toHaveLength(1);
    const url = new URL(sent[0].request.url, 'http://x');
    expect(url.searchParams.get('groupBy')).toBe(groupBy);
    expect(url.searchParams.get('tz')).toBeTruthy();

    expect(host.querySelectorAll('[data-report-kpi]').length).toBe(definition.kpis.length);
    const rows = host.querySelectorAll('[data-report-row]');
    expect(rows.length).toBeGreaterThan(0);
    const visible = grouping.columns.filter((column) => !column.hideWhenZero);
    expect(rows[0].querySelectorAll('td').length).toBeGreaterThanOrEqual(visible.length);
    expect(host.querySelector('[data-report-totals]')?.textContent).toContain('lis.analytics.total');
    // No cell is left reading "undefined" or "NaN".
    expect(host.querySelector('[data-report-table]')?.textContent).not.toMatch(/undefined|NaN/);
    if (grouping.chart?.type === 'timeline' || grouping.chart?.type === 'ranked' || grouping.chart?.type === 'columns') {
      expect(host.querySelector('[data-report-chart] app-echart')).not.toBeNull();
    }
  });

  it('names the row of visits with no doctor, and links each doctor to his page', async () => {
    const doctors = ANALYTICS_REPORTS.find((report) => report.key === 'doctors')!;
    const { host } = await open(doctors);
    const none = host.querySelector('[data-report-row-key="none"] [data-report-cell="label"]');
    expect(none?.textContent).toContain('lis.analytics.none.doctor');
    expect(host.querySelector('[data-report-row-key="r1"] [data-report-cell="label"] a')?.getAttribute('href')).toBe('/doctors/r1');
  });

  it('hides a doctor’s money — tiles and columns — from a caller the server sent none to', async () => {
    const doctors = ANALYTICS_REPORTS.find((report) => report.key === 'doctors')!;
    const { host } = await open(doctors, '', { money: false });
    expect(host.querySelector('[data-report-kpi="commission"]')).toBeNull();
    expect(host.querySelector('[data-report-cell="commission"]')).toBeNull();
    expect(host.querySelector('[data-report-money-hidden]')).not.toBeNull();
  });

  it('asks again when the grouping changes, and draws the new columns only once they arrive', async () => {
    const revenue = ANALYTICS_REPORTS.find((report) => report.key === 'revenue')!;
    const { harness, page, host, flush } = await open(revenue);
    expect(host.querySelector('[data-report-cell="key"]')).not.toBeNull();
    page.setGroupBy('branch');
    harness.detectChanges();
    // Until the answer lands, the day columns stay — dimmed — over the day rows.
    expect(host.querySelector('[data-report-cell="key"]')).not.toBeNull();
    const sent = await flush();
    expect(sent).toHaveLength(1);
    expect(host.querySelector('[data-report-cell="key"]')).toBeNull();
    expect(host.querySelector('[data-report-cell="label"]')).not.toBeNull();
  });

  it('sorts by a column, largest first, then smallest, then as the server sent it', async () => {
    const tests = ANALYTICS_REPORTS.find((report) => report.key === 'tests')!;
    const { harness, host } = await open(tests);
    const order = () => [...host.querySelectorAll('[data-report-row]')].map((row) => row.getAttribute('data-report-row-key'));
    // As sent: r1 (3 ordered), r2 (4), none (5).
    expect(order()).toEqual(['r1', 'r2', 'none']);
    const click = () => {
      host.querySelector<HTMLButtonElement>('[data-report-sort="ordered"]')!.click();
      harness.detectChanges();
    };
    click();
    expect(order()).toEqual(['none', 'r2', 'r1']);
    click();
    expect(order()).toEqual(['r1', 'r2', 'none']);
    // A third click lets go of the column: the server's order again.
    click();
    expect(host.querySelector('[aria-sort]')).toBeNull();
  });

  describe('the tests report drills down', () => {
    const tests = () => ANALYTICS_REPORTS.find((report) => report.key === 'tests')!;
    const asked = (request: TestRequest) => new URL(request.request.url, 'http://x').searchParams;
    const settle = async (harness: RouterTestingHarness) => {
      await harness.fixture.whenStable();
      harness.detectChanges();
      await harness.fixture.whenStable();
      harness.detectChanges();
    };

    it('from a test to the patients who had it — the period kept — and follows the URL there and back', async () => {
      const { harness, host, flush } = await open(tests());
      const link = host.querySelector<HTMLAnchorElement>('[data-report-row-key="r1"] [data-report-cell="label"] a')!;
      const href = new URL(link.getAttribute('href')!, 'http://x');
      expect(href.pathname).toBe('/analytics/tests');
      expect(Object.fromEntries(href.searchParams)).toMatchObject({ test: 'r1', groupBy: 'visit', period: 'thisMonth' });
      // The row of tests nobody can name has nowhere to go.
      expect(host.querySelector('[data-report-row-key="none"] [data-report-cell="label"] a')).toBeNull();

      link.click();
      await settle(harness);
      const [drilled] = await flush();
      expect(asked(drilled).get('testId')).toBe('r1');
      expect(asked(drilled).get('groupBy')).toBe('visit');
      expect(host.querySelector('[data-report-cell="stage"]')?.textContent).toContain('lis.analytics.stages.inLab');

      // Back, as the browser would: no test, by test again.
      await harness.navigateByUrl('/analytics/tests?period=thisMonth&groupBy=test');
      await settle(harness);
      const [back] = await flush();
      expect(back).toBeTruthy();
      expect(asked(back).get('testId')).toBeNull();
      expect(asked(back).get('groupBy')).toBe('test');
    });

    it('from a day to that day’s patients, the test picked staying picked', async () => {
      const { host, sent } = await open(tests(), '?groupBy=period&test=T1');
      expect(asked(sent[0]).get('testId')).toBe('T1');
      const link = host.querySelector('[data-report-row-key="2026-09-29"] [data-report-cell="key"] a');
      const href = new URL(link!.getAttribute('href')!, 'http://x');
      expect(Object.fromEntries(href.searchParams)).toMatchObject({
        period: 'custom',
        from: '2026-09-29',
        to: '2026-09-29',
        groupBy: 'visit',
        test: 'T1',
      });
    });

    it('names the test for a role without the catalogue, and clears it in one click', async () => {
      const { harness, host, flush } = await open(tests(), '?groupBy=visit&test=T1', {
        extra: { test: { _id: 'T1', name: { ar: 'سكر صائم', en: 'Fasting glucose' }, code: 'FBS' } },
      });
      expect(host.querySelector('[data-report-test]')).toBeNull();
      const chip = host.querySelector('[data-report-test-chip]');
      expect(chip?.textContent).toContain('FBS');

      (host.querySelector('[data-report-test-clear] button') ?? host.querySelector('[data-report-test-clear]'))!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await settle(harness);
      const [cleared] = await flush();
      expect(cleared).toBeTruthy();
      expect(asked(cleared).get('testId')).toBeNull();
      expect(host.querySelector('[data-report-test-chip]')).toBeNull();
    });

    it('sends no test to a report that has no such filter', async () => {
      const revenue = ANALYTICS_REPORTS.find((report) => report.key === 'revenue')!;
      const { sent } = await open(revenue, '?test=T1');
      expect(asked(sent[0]).get('testId')).toBeNull();
    });
  });

  it('opens the custom range picker without asking for anything until both days are picked', async () => {
    const revenue = ANALYTICS_REPORTS.find((report) => report.key === 'revenue')!;
    const { harness, page, host, http } = await open(revenue);
    const asked = () => http.match((req) => req.url.includes('analytics/revenue?'));
    const settle = async () => {
      harness.detectChanges();
      await harness.fixture.whenStable();
      harness.detectChanges();
    };

    page.setPeriod('custom');
    await settle();
    expect(host.querySelector('[data-report-range]')).not.toBeNull();
    // It opens on the month already on screen — the same window, asked for again.
    expect(asked()).toHaveLength(1);

    page.setCustom({ from: '2026-09-01', to: null });
    await settle();
    expect(host.querySelector('[data-report-range-hint]')).not.toBeNull();
    expect(asked()).toHaveLength(0);

    page.setCustom({ from: '2026-09-01', to: '2026-09-30' });
    await settle();
    const [request] = asked();
    expect(new URL(request.request.url, 'http://x').searchParams.get('from')).toBe(new Date(2026, 8, 1).toISOString());
  });

  it('a range picked IN THE PICKER, one day then another, is the range asked for', async () => {
    // The page binds `[ngModel]` to the value the picker just gave it, so the picker is handed back
    // `{ from, to: null }` after the first click. It used to read that missing end as 1 January 1970
    // — "complete" — and start a new range on every click: no range could ever be finished.
    const revenue = ANALYTICS_REPORTS.find((report) => report.key === 'revenue')!;
    const { harness, page, http } = await open(revenue);
    const asked = () => http.match((req) => req.url.includes('analytics/revenue?'));
    const settle = async () => {
      harness.detectChanges();
      await harness.fixture.whenStable();
      harness.detectChanges();
    };
    page.setPeriod('custom');
    await settle();
    asked();

    const picker = harness.fixture.debugElement.query(By.directive(Datepicker)).componentInstance as Datepicker;
    picker.selectDay(new Date(2026, 7, 10));
    await settle();
    expect(picker.end()).toBeNull();
    expect(asked()).toHaveLength(0);

    picker.selectDay(new Date(2026, 8, 20));
    await settle();
    const [request] = asked();
    expect(request, 'the second day completes the range').toBeTruthy();
    const url = new URL(request.request.url, 'http://x');
    expect(url.searchParams.get('from')).toBe(new Date(2026, 7, 10).toISOString());
    expect(url.searchParams.get('to')).toBe(new Date(2026, 8, 21).toISOString());
  });

  it('exports what is on screen — its columns, its rows — summing only counts and money', async () => {
    const collections = ANALYTICS_REPORTS.find((report) => report.key === 'collections')!;
    // The menu itself draws in the layout's page head, which this spec does not mount.
    const { page, exporter } = await open(collections);
    expect(page.canExport).toBe(true);
    // PDF and print only: no Excel or CSV on the reports (the owner, 2026-11-26).
    expect(page.exportFormats.map((f: { format: string }) => f.format)).toEqual(['pdf', 'print']);
    await page.export('xlsx');
    expect(exporter.render).toHaveBeenCalledTimes(1);
    const [envelope, format, options] = exporter.render.mock.calls[0] as unknown as [any, string, any];
    expect(format).toBe('xlsx');
    // Method, payments, collected, share.
    expect(envelope.headers).toHaveLength(4);
    expect(envelope.rows).toHaveLength(2);
    expect(options.summable).toEqual([1, 2]);
    expect(typeof envelope.rows[0][2]).toBe('number');
    expect(typeof envelope.rows[0][3]).toBe('string');
  });

  it('offers no export to a role without analytics:export', async () => {
    const collections = ANALYTICS_REPORTS.find((report) => report.key === 'collections')!;
    const granted = new Set([...ALL].filter((key) => key !== PERM.analyticsExport));
    const { page, exporter } = await open(collections, '', { granted });
    expect(page.canExport).toBe(false);
    await page.export('xlsx');
    expect(exporter.render).not.toHaveBeenCalled();
  });
});

describe('the reports hub', () => {
  it('lists only the reports the role can open, under their headings', async () => {
    configure(new Set([PERM.analyticsView, PERM.patientsView, PERM.visitsView]));
    const harness = await RouterTestingHarness.create('/analytics');
    const host = harness.routeNativeElement as HTMLElement;
    const listed = [...host.querySelectorAll('[data-analytics-report]')].map((link) => link.getAttribute('data-analytics-report'));
    expect(listed.sort()).toEqual(['cancellations', 'patients', 'tests']);
    expect(host.querySelector('[data-analytics-family="money"]')).toBeNull();
    expect(host.querySelector('[data-analytics-report="patients"]')?.getAttribute('href')).toBe('/analytics/patients');
  });

  it('says so when the role can open none', async () => {
    configure(new Set([PERM.analyticsView]));
    const harness = await RouterTestingHarness.create('/analytics');
    expect((harness.routeNativeElement as HTMLElement).querySelector('[data-analytics-none]')).not.toBeNull();
  });
});
