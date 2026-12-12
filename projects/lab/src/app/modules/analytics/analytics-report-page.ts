import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ExportFormat, ExportRenderer } from '@space/core-export';
import { ApiError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { LangService } from '@space/core-translate';
import { Alert, Btn, Card, Datepicker, Kpi, Loading, MenuItem, Option, PageHeadActions, Popup, Select } from '@space/ui';
import type { EChartsCoreOption } from 'echarts/core';
import { catchError, filter, of, switchMap, tap } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { darkModeSignal } from '../../shared/echart/chart-palette';
import { EChart } from '../../shared/echart/echart';
import {
  AxisLabel,
  countColumnsOptions,
  formatMoney,
  formatWhole,
  moneyOptions,
  rankedBarsOptions,
} from '../home/dashboard-charts';
import { DashboardPreset } from '../home/dashboard-period';
import {
  ChartFormat,
  ReportColumn,
  ReportDefinition,
  ReportGrouping,
  ReportKpi,
  ReportLink,
  reportDefinition,
  reportTitleKey,
} from './analytics-catalog';
import {
  CellContext,
  bucketLabel,
  cellText,
  compareSortValues,
  exportCell,
  figureText,
  localizedText,
  isNumeric,
  isSummable,
  sortValue,
  totalText,
  valueAt,
} from './analytics-format';
import {
  ANALYTICS_PERIODS,
  AnalyticsPeriodKey,
  DayRange,
  analyticsWindow,
  dayOf,
  isPeriodKey,
  presetDays,
} from './analytics-period';
import { AnalyticsApi } from './data-access/analytics.api';
import { AnalyticsQuery, AnalyticsReport, AnalyticsRow } from './data-access/analytics.models';

/** How many bars a ranked chart draws when its spec does not say. */
const RANKED_TOP = 12;

interface ShownReport {
  report: AnalyticsReport;
  grouping: ReportGrouping;
}

/**
 * One report, whichever: the catalogue entry its route names
 * (`data.analyticsReport`) says what to ask for and how to draw it — headline
 * figures, a chart, and a table with its totals — over a period, a branch and a
 * grouping kept in the URL, so a report can be bookmarked or sent as a link.
 * A report may narrow further (`filters`): the tests report to one test.
 *
 * The URL is also how a row drills down — a test's name opens its patients by
 * navigating to this same page with other params — so the page follows its
 * query string for as long as it is open, not only when it opens.
 *
 * What is DRAWN always follows the report that ARRIVED, not the grouping just
 * picked: until the new answer lands, the old figures stay under the old
 * columns, dimmed, rather than the new columns reading fields the old rows
 * do not have.
 *
 * Money a caller may not see never arrives — a missing total hides its tile,
 * `report.money` hides the money columns — and Export builds the file here,
 * from exactly what is on screen.
 */
@Component({
  selector: 'app-analytics-report-page',
  templateUrl: './analytics-report-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    RouterLink,
    Alert,
    Btn,
    Card,
    Datepicker,
    Kpi,
    Loading,
    MenuItem,
    Option,
    PageHeadActions,
    Popup,
    Select,
    EChart,
  ],
})
export class AnalyticsReportPage {
  protected readonly PERM = PERM;
  protected readonly periods = ANALYTICS_PERIODS;
  protected readonly exportFormats: { format: ExportFormat; icon: string }[] = [
    { format: 'pdf', icon: 'pdf' },
    { format: 'print', icon: 'print' },
  ];

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(AnalyticsApi);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);
  private readonly exporter = inject(ExportRenderer);
  private readonly dark = darkModeSignal();
  private readonly permissions = inject(PermissionsService);
  protected readonly canBranches = this.permissions.has(PERM.branchesView);
  /** The download menu. The file is built here from what is already on screen, so this is the only gate it has. */
  protected readonly canExport = this.permissions.has(PERM.analyticsExport);
  /** The test picker reads the catalogue's lookup; without it a test reached by a link shows as a chip to clear. */
  protected readonly canPickTest = this.permissions.has(PERM.testDefinitionsView);

  /**
   * Static per route — each report is its own route, so this page is never
   * reused for another report and the route's data never changes under it.
   */
  protected readonly definition: ReportDefinition = reportDefinition(this.route.snapshot.data['analyticsReport'])!;
  protected readonly titleKey = reportTitleKey(this.definition.key);
  protected readonly filtersByTest = !!this.definition.filters?.includes('test');

  // The first render reads the URL it opened on; `readUrl` follows it after
  // that (a drill-down, Back), and every change made here is written back.
  private readonly opened = this.route.snapshot.queryParamMap;
  protected readonly periodKey = signal<AnalyticsPeriodKey>(
    isPeriodKey(this.opened.get('period')) ? (this.opened.get('period') as AnalyticsPeriodKey) : this.definition.defaultPeriod,
  );
  protected readonly custom = signal<DayRange>({ from: this.opened.get('from'), to: this.opened.get('to') });
  protected readonly branch = signal<string | null>(this.opened.get('branch') || null);
  protected readonly groupBy = signal<string>(this.groupingIn(this.opened));
  protected readonly test = signal<string | null>(this.testIn(this.opened));

  protected readonly report = signal<AnalyticsReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly exporting = signal(false);
  protected readonly sort = signal<{ id: string; direction: 1 | -1 } | null>(null);

  private readonly branchSelect = viewChild<Select>('branches');
  private readonly mode = computed(() => (this.dark() ? 'dark' : 'light'));

  /** The instants asked for — null while a custom range is incomplete or too long. */
  protected readonly window = computed(() => analyticsWindow(this.periodKey(), this.custom()));
  private readonly query = computed<AnalyticsQuery | null>(() => {
    const window = this.window();
    return window
      ? { ...window, branchId: this.branch(), groupBy: this.groupBy(), ...(this.filtersByTest ? { testId: this.test() } : {}) }
      : null;
  });

  /** The test the report on screen was narrowed to, named by the server — the picker may not have it among its 50. */
  protected readonly namedTest = computed<{ _id: string; label: string } | null>(() => {
    const test = this.report()?.test;
    if (!test || test._id !== this.test()) return null;
    const name = localizedText(test.name, this.lang.lang() as 'ar' | 'en');
    return { _id: test._id, label: test.code && test.code !== name ? `${name} (${test.code})` : name };
  });

  /** The report on screen, and the grouping it was ANSWERED for. */
  protected readonly shown = computed<ShownReport | null>(() => {
    const report = this.report();
    if (!report) return null;
    const grouping =
      this.definition.groupings.find((candidate) => candidate.key === report.groupBy) ?? this.definition.groupings[0];
    return { report, grouping };
  });

  private readonly context = computed<CellContext | null>(() => {
    const shown = this.shown();
    if (!shown) return null;
    // Read so a language switch redraws every cell.
    const lang = this.lang.lang() as 'ar' | 'en';
    return {
      lang,
      t: (key, params) => this.transloco.translate(key, params),
      noneLabel: this.transloco.translate(`lis.analytics.none.${shown.grouping.noneKey ?? 'unknown'}`),
      totals: shown.report.totals,
      bucket: shown.report.period.bucket,
    };
  });

  /** The columns drawn: the money ones only when the report carries money, an all-zero method left out. */
  protected readonly columns = computed<ReportColumn[]>(() => {
    const shown = this.shown();
    if (!shown) return [];
    const { report, grouping } = shown;
    return grouping.columns.filter(
      (column) =>
        (!column.money || report.money) &&
        !(column.hideWhenZero && report.rows.every((row) => !Number(valueAt(row, column.key)))),
    );
  });

  /** The headline figures the totals carry — one the caller may not see is not there at all. */
  protected readonly kpis = computed<ReportKpi[]>(() => {
    const report = this.report();
    return report ? this.definition.kpis.filter((kpi) => report.totals[kpi.key] !== undefined) : [];
  });

  protected readonly rows = computed<AnalyticsRow[]>(() => {
    const shown = this.shown();
    const ctx = this.context();
    if (!shown || !ctx) return [];
    const sort = this.sort();
    const column = sort ? this.columns().find((candidate) => candidate.id === sort.id) : undefined;
    if (!sort || !column) return shown.report.rows;
    return [...shown.report.rows].sort((a, b) =>
      compareSortValues(sortValue(column, a, ctx), sortValue(column, b, ctx), sort.direction),
    );
  });

  protected readonly chart = computed<{ titleKey: string; options: EChartsCoreOption; height: number } | null>(() => {
    const shown = this.shown();
    const ctx = this.context();
    const spec = shown?.grouping.chart;
    if (!shown || !ctx || !spec || !shown.report.rows.length) return null;
    const { report, grouping } = shown;
    const mode = this.mode();
    const titleKey = `lis.analytics.charts.${spec.titleKey}`;

    switch (spec.type) {
      case 'timeline': {
        const labels: AxisLabel[] = report.period.keys.map((key) => ({
          short: bucketLabel(key, report.period.bucket, ctx.lang, false),
          long: bucketLabel(key, report.period.bucket, ctx.lang, true),
        }));
        const byKey = new Map(report.rows.map((row) => [row.key, row]));
        const valuesOf = (key: string) => report.period.keys.map((bucket) => Number(byKey.get(bucket)?.[key]) || 0);
        const options =
          spec.format === 'money'
            ? moneyOptions(
                mode,
                labels,
                spec.series.map((series) => ({
                  name: ctx.t(series.labelKey),
                  values: valuesOf(series.key),
                  slot: series.slot,
                  kind: series.kind,
                })),
              )
            : countColumnsOptions(mode, labels, valuesOf(spec.series[0].key), ctx.t(spec.series[0].labelKey));
        return { titleKey, options, height: 280 };
      }
      case 'ranked': {
        const labelColumn = grouping.columns[0];
        const valueColumn = grouping.columns.find((column) => column.key === spec.key);
        const bars = report.rows
          .map((row) => ({ label: cellText(labelColumn, row, ctx), value: Number(row[spec.key]) || 0 }))
          .filter((bar) => bar.value > 0)
          .sort((a, b) => b.value - a.value)
          .slice(0, spec.top ?? RANKED_TOP);
        if (!bars.length) return null;
        const options = rankedBarsOptions(
          mode,
          bars,
          valueColumn ? ctx.t(valueColumn.labelKey) : '',
          '',
          this.chartFormat(spec.format),
        );
        return { titleKey, options, height: Math.max(120, bars.length * 34 + 16) };
      }
      case 'columns': {
        const labelColumn = grouping.columns[0];
        const labels = report.rows.map((row) => {
          const text = cellText(labelColumn, row, ctx);
          return { short: text, long: text };
        });
        const options = countColumnsOptions(
          mode,
          labels,
          report.rows.map((row) => Number(row[spec.key]) || 0),
          ctx.t(`lis.analytics.columns.${spec.key}`),
        );
        return { titleKey, options, height: 260 };
      }
      case 'totals': {
        const labels = spec.keys.map((key) => {
          const text = ctx.t(`lis.analytics.columns.${key}`);
          return { short: text, long: text };
        });
        const values = spec.keys.map((key) => Number(report.totals[key]) || 0);
        if (values.every((value) => !value)) return null;
        const options =
          spec.format === 'money'
            ? moneyOptions(mode, labels, [{ name: ctx.t(titleKey), values, slot: 3, kind: 'bar' }])
            : countColumnsOptions(mode, labels, values, ctx.t(titleKey));
        return { titleKey, options, height: 240 };
      }
    }
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.readUrl(params));

    toObservable(this.query)
      .pipe(
        tap(() => this.writeUrl()),
        filter((query): query is AnalyticsQuery => !!query),
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((query) =>
          this.api.report(this.definition.key, query).pipe(
            catchError((error: unknown) => {
              this.error.set(error instanceof ApiError ? error.message : this.transloco.translate('common.loadError'));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((report) => {
        if (report) this.report.set(report);
        this.loading.set(false);
      });
  }

  // ── filters ───────────────────────────────────────────────────────────────

  protected setPeriod(key: AnalyticsPeriodKey): void {
    // "Custom" opens on the days the period on screen already covers.
    if (key === 'custom' && !this.custom().from) {
      const current = this.periodKey();
      this.custom.set(presetDays(current === 'custom' ? 'thisMonth' : (current as DashboardPreset)));
    }
    this.periodKey.set(key);
  }

  /** The picker writes `{ from, to }` days; its first click leaves `to` empty, and nothing is asked until both are there. */
  protected setCustom(range: Partial<DayRange> | null): void {
    this.custom.set({ from: range?.from ?? null, to: range?.to ?? null });
  }

  protected setBranch(branch: string | null): void {
    this.branch.set(branch || null);
  }

  protected setGroupBy(groupBy: string): void {
    this.sort.set(null);
    this.groupBy.set(groupBy);
  }

  protected setTest(test: string | null): void {
    this.test.set(test || null);
  }

  /** The test option the picker's loaded page does not have — the one the URL names. */
  protected missingTest(options: readonly { _id: string }[] | undefined): { _id: string; label: string } | null {
    const named = this.namedTest();
    return named && !options?.some((option) => option._id === named._id) ? named : null;
  }

  protected periodLabel(key: AnalyticsPeriodKey): string {
    return this.transloco.translate(key === 'custom' ? 'lis.analytics.presets.custom' : `lis.home.dash.presets.${key}`);
  }

  /** True when a custom range was picked but cannot be asked for — incomplete, or past the server's limit. */
  protected readonly customIncomplete = computed(() => this.periodKey() === 'custom' && !this.window());

  /** The grouping a URL names, if the report offers it; else the report's first. */
  private groupingIn(params: ParamMap): string {
    const asked = params.get('groupBy');
    return this.definition.groupings.some((grouping) => grouping.key === asked) ? asked! : this.definition.groupings[0].key;
  }

  private testIn(params: ParamMap): string | null {
    return this.filtersByTest ? params.get('test') || null : null;
  }

  /**
   * The URL as it stands now, onto the filters. Setting a signal to the value it
   * holds changes nothing, so the echo of `writeUrl` is a no-op; the custom range
   * is an object, compared by its days.
   */
  private readUrl(params: ParamMap): void {
    const period = params.get('period');
    this.periodKey.set(isPeriodKey(period) ? period : this.definition.defaultPeriod);
    const custom = { from: params.get('from'), to: params.get('to') };
    if (custom.from !== this.custom().from || custom.to !== this.custom().to) this.custom.set(custom);
    this.branch.set(params.get('branch') || null);
    const groupBy = this.groupingIn(params);
    if (groupBy !== this.groupBy()) this.setGroupBy(groupBy);
    this.test.set(this.testIn(params));
  }

  private writeUrl(): void {
    const custom = this.periodKey() === 'custom' ? this.custom() : null;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        period: this.periodKey(),
        from: custom?.from ?? null,
        to: custom?.to ?? null,
        branch: this.branch(),
        groupBy: this.groupBy(),
        ...(this.filtersByTest ? { test: this.test() } : {}),
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ── table ─────────────────────────────────────────────────────────────────

  protected sortBy(column: ReportColumn): void {
    const current = this.sort();
    if (current?.id !== column.id) {
      // Figures start largest first; names, A to Z.
      this.sort.set({ id: column.id, direction: isNumeric(column.kind) ? -1 : 1 });
    } else if (current.direction === (isNumeric(column.kind) ? -1 : 1)) {
      this.sort.set({ id: column.id, direction: current.direction === 1 ? -1 : 1 });
    } else {
      this.sort.set(null);
    }
  }

  protected cell(column: ReportColumn, row: AnalyticsRow): string {
    const ctx = this.context();
    return ctx ? cellText(column, row, ctx) : '';
  }

  protected total(column: ReportColumn, index: number): string {
    const ctx = this.context();
    return ctx ? totalText(column, index, ctx) : '';
  }

  protected numeric(column: ReportColumn): boolean {
    return isNumeric(column.kind);
  }

  protected linkOf(column: ReportColumn, row: AnalyticsRow): ReportLink | null {
    return column.link ? column.link(row) : null;
  }

  protected kpiValue(kpi: ReportKpi): string {
    const ctx = this.context();
    const value = this.report()?.totals[kpi.key];
    return ctx ? figureText(kpi.kind, value, ctx) : '';
  }

  private chartFormat(format: ChartFormat): (value: number) => string {
    switch (format) {
      case 'money':
        return formatMoney;
      case 'hours':
      case 'minutes':
        return (value) => this.transloco.translate(`lis.analytics.units.${format}`, { value });
      default:
        return formatWhole;
    }
  }

  // ── export ────────────────────────────────────────────────────────────────

  /** The table as it stands — same columns, same order, same words — as a file or a print. */
  protected async export(format: ExportFormat): Promise<void> {
    if (!this.canExport) return;
    const shown = this.shown();
    const ctx = this.context();
    if (!shown || !ctx || this.exporting()) return;
    const columns = this.columns();
    const title = this.transloco.translate(this.titleKey);
    const header = (key: string) => {
      const text = this.transloco.translate(key);
      return { ar: text, en: text };
    };

    this.exporting.set(true);
    try {
      await this.exporter.render(
        {
          name: { ar: title, en: title },
          filters: this.exportFilters(shown),
          headers: columns.map((column) => header(column.labelKey)),
          rows: this.rows().map((row) => columns.map((column) => exportCell(column, row, ctx))),
        },
        format,
        {
          fileName: `${title} ${dayOf(new Date(shown.report.period.from))}`,
          summable: columns.flatMap((column, index) => (isSummable(column) ? [index] : [])),
        },
      );
    } finally {
      this.exporting.set(false);
    }
  }

  private exportFilters(shown: ShownReport): Record<string, string> {
    const t = (key: string) => this.transloco.translate(key);
    const { period } = shown.report;
    const lastDay = new Date(new Date(period.to).getTime() - 1);
    const day = (date: Date) => dayOf(date).split('-').reverse().join('/');
    const branchName = shown.report.branch
      ? (this.branchSelect()?.data() as { _id: string; label: string }[] | undefined)?.find((option) => option._id === shown.report.branch)?.label
      : t('lis.analytics.allBranches');
    return {
      [t('lis.analytics.period')]: `${day(new Date(period.from))} – ${day(lastDay)}`,
      ...(branchName ? { [t('lis.analytics.branch')]: branchName } : {}),
      ...(this.filtersByTest ? { [t('lis.analytics.test')]: this.namedTest()?.label ?? t('lis.analytics.allTests') } : {}),
      ...(this.definition.groupings.length > 1
        ? { [t('lis.analytics.groupByLabel')]: t(`lis.analytics.groupBy.${shown.grouping.key}`) }
        : {}),
    };
  }
}
