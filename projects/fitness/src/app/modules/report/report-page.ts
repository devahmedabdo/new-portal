import { DecimalPipe, formatDate, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Icon } from '@space/ui';
import { map } from 'rxjs';

import { localDateKey, parseDateKey } from '../../core/dates';
import '../../core/locale';
import { MacroKey } from '../../core/nutrition/totals';
import {
  nutritionSeries,
  percentChange,
  previousWindow,
  REPORT_RANGES,
  ReportRange,
  reportWindow,
  summarizeReport,
  trainingSeries,
  weightSeries,
} from '../../core/reports/report';
import { ExerciseLogStore } from '../../core/stores/exercise-log.store';
import { MealsStore } from '../../core/stores/meals.store';
import { MeasurementsStore } from '../../core/stores/measurements.store';
import { ProfileStore } from '../../core/stores/profile.store';
import { chartColor, ChartLabel, ChartTarget, ChartTone, LineChart, LineSeries } from '../../shared/line-chart/line-chart';

export type MacroView = 'all' | 'protein' | 'carbs' | 'fat';
export const MACRO_VIEWS: readonly MacroView[] = ['all', 'protein', 'carbs', 'fat'];

/** The same colour for each macro as its bar on Today. */
const MACRO_TONE: Readonly<Record<Exclude<MacroKey, 'calories'>, ChartTone>> = {
  protein: 'primary',
  carbs: 'secondary',
  fat: 'warning',
};

const asRange = (value: string | null): ReportRange =>
  REPORT_RANGES.includes(value as ReportRange) ? (value as ReportRange) : 'week';

/**
 * The report: how the last week, month or six months actually went.
 *
 * Everything is worked out from what is on the device (`core/reports`), so it
 * is as offline as the rest of the app. The range lives in `?range=` — a
 * reload or the back button keeps it — and each chart opens on its newest
 * point, with the figure above it following a finger along the line.
 *
 * Averages are over LOGGED days: a day with nothing written down is left out,
 * not counted as a day of eating nothing, and the page says how many days the
 * figures stand on.
 */
@Component({
  selector: 'app-report-page',
  imports: [TranslocoDirective, RouterLink, DecimalPipe, NgTemplateOutlet, Icon, LineChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './report-page.html',
})
export class ReportPage {
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  protected readonly lang = inject(LangService);
  private readonly meals = inject(MealsStore);
  private readonly logs = inject(ExerciseLogStore);
  private readonly measurements = inject(MeasurementsStore);
  private readonly profile = inject(ProfileStore);

  /**
   * The active bundle, read by every computed that translates: a direct visit
   * to /report builds the charts before the bundle has arrived, and without
   * this dependency their labels would stay raw keys.
   */
  private readonly bundle = toSignal(this.transloco.selectTranslation(), { initialValue: null });
  private tr(key: string, params?: Record<string, unknown>): string {
    this.bundle();
    return this.transloco.translate(key, params);
  }

  protected readonly ranges = REPORT_RANGES;
  protected readonly macroViews = MACRO_VIEWS;

  protected readonly range = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((params) => asRange(params.get('range')))), {
    initialValue: 'week' as ReportRange,
  });
  protected readonly rangeIndex = computed(() => this.ranges.indexOf(this.range()));
  protected readonly macroView = signal<MacroView>('all');
  protected readonly macroTone = MACRO_TONE;
  protected readonly colorOf = chartColor;

  private readonly today = localDateKey();
  protected readonly window = computed(() => reportWindow(this.range(), this.today));
  private readonly previous = computed(() => previousWindow(this.window()));
  protected readonly targets = this.profile.targets;

  private readonly data = computed(() => ({
    meals: this.meals.all(),
    measurements: this.measurements.all(),
    logs: this.logs.all(),
  }));

  protected readonly summary = computed(() => summarizeReport(this.window(), this.data(), this.targets()));
  private readonly previousSummary = computed(() => summarizeReport(this.previous(), this.data(), this.targets()));

  /** Average calories against the period before, in percent — null with nothing to compare. */
  protected readonly caloriesChange = computed(() =>
    percentChange(this.summary().average?.calories, this.previousSummary().average?.calories),
  );
  protected readonly volumeChange = computed(() =>
    this.previousSummary().volume ? percentChange(this.summary().volume, this.previousSummary().volume) : null,
  );

  /** "21 Sep – 27 Sep" above the charts. */
  protected readonly period = computed(() => {
    const locale = this.lang.lang();
    const w = this.window();
    const sameYear = w.from.slice(0, 4) === w.to.slice(0, 4);
    const from = formatDate(parseDateKey(w.from), sameYear ? 'd MMM' : 'd MMM y', locale);
    return `${from} – ${formatDate(parseDateKey(w.to), 'd MMM y', locale)}`;
  });

  protected readonly labels = computed<ChartLabel[]>(() => {
    const locale = this.lang.lang();
    const w = this.window();
    return w.buckets.map((bucket) => {
      const date = parseDateKey(bucket.key);
      if (w.bucket === 'week') {
        return {
          short: formatDate(date, 'd/M', locale),
          long: this.tr('fit.report.weekOf', { date: formatDate(date, 'd MMM', locale) }),
        };
      }
      return {
        short: w.range === 'week' ? this.weekday(date, locale) : formatDate(date, 'd/M', locale),
        long: bucket.key === this.today ? this.tr('fit.today.title') : formatDate(date, 'EEEE d MMMM', locale),
      };
    });
  });

  /** A short weekday under a week's chart. Arabic has no abbreviations — "الأحد" is shortened to "أحد". */
  private weekday(date: Date, locale: string): string {
    return locale === 'ar' ? formatDate(date, 'EEEE', 'ar').replace(/^ال/, '') : formatDate(date, 'EEE', locale);
  }

  protected readonly caloriesSeries = computed<LineSeries[]>(() => [
    {
      key: 'calories',
      label: this.tr('fit.macros.calories'),
      tone: 'success',
      values: nutritionSeries(this.data().meals, this.window(), 'calories'),
    },
  ]);

  protected readonly caloriesTarget = computed<ChartTarget | null>(() => {
    const targets = this.targets();
    return targets ? { value: targets.calories.value, label: this.tr('fit.report.limit'), kind: 'limit' } : null;
  });

  protected readonly macroSeries = computed<LineSeries[]>(() => {
    const view = this.macroView();
    const keys = view === 'all' ? (['protein', 'carbs', 'fat'] as const) : [view];
    return keys.map((key) => ({
      key,
      label: this.tr(`fit.macros.${key}`),
      tone: MACRO_TONE[key],
      values: nutritionSeries(this.data().meals, this.window(), key),
    }));
  });

  /** Only one macro at a time has its target drawn: three dashed lines would be noise. */
  protected readonly macroTarget = computed<ChartTarget | null>(() => {
    const view = this.macroView();
    const targets = this.targets();
    if (view === 'all' || !targets) return null;
    return view === 'protein'
      ? { value: targets.protein.value, label: this.tr('fit.report.goal'), kind: 'goal' }
      : { value: targets[view].value, label: this.tr('fit.report.limit'), kind: 'limit' };
  });

  protected readonly weightSeries = computed<LineSeries[]>(() => [
    {
      key: 'weight',
      label: this.tr('fit.body.fields.weightKg'),
      tone: 'primary',
      values: weightSeries(this.data().measurements, this.window()),
    },
  ]);

  protected readonly trainingSeries = computed<LineSeries[]>(() => [
    {
      key: 'volume',
      label: this.tr('fit.report.training.volume'),
      tone: 'warning',
      values: trainingSeries(this.data().logs, this.window(), 'volume'),
    },
  ]);

  /** The first weighing of the period to the last, as a size and a direction — the arrow carries the sign. */
  protected readonly weightDelta = computed(() => {
    const change = this.summary().weightChange;
    if (change === null) return null;
    return { amount: Math.abs(change), direction: change < 0 ? 'down' : change > 0 ? 'up' : 'flat' };
  });

  protected readonly hasNutrition = computed(() => this.summary().loggedDays > 0);
  protected readonly hasWeight = computed(() => this.weightSeries()[0].values.some((v) => v !== null));
  protected readonly hasTraining = computed(() => this.summary().sets > 0);

  /** The four "stayed within" rings — only with targets to stay within and days to count. */
  protected readonly adherence = computed(() => {
    const s = this.summary();
    if (!this.targets() || !s.loggedDays) return null;
    const ring = (key: MacroKey, count: number, tone: ChartTone, labelKey: string) => ({
      key,
      count,
      tone,
      labelKey,
      percent: Math.round((count * 100) / s.loggedDays),
    });
    return [
      ring('calories', s.withinCalories, 'success', 'fit.report.adherence.calories'),
      ring('protein', s.proteinMet, 'primary', 'fit.report.adherence.protein'),
      ring('carbs', s.withinCarbs, 'secondary', 'fit.report.adherence.carbs'),
      ring('fat', s.withinFat, 'warning', 'fit.report.adherence.fat'),
    ];
  });

  protected setRange(range: ReportRange): void {
    void this.router.navigate([], { queryParams: { range }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
