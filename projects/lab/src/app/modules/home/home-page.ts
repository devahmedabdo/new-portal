import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { doctorTitle } from '@lab-shared/models';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LangService, localize, LocalizedPipe } from '@space/core-translate';
import { Alert, Btn, Icon, Loading, Option, Select } from '@space/ui';
import { of } from 'rxjs';
import { catchError, filter, switchMap, tap } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import { PERM } from '../../core/permissions/perm-keys';
import { SystemInitService } from '../../core/system/system-init.service';
import {
  ChartMode,
  darkModeSignal,
  ORDINAL,
  PAYMENT_METHOD_ORDER,
  SERIES,
  VISIT_PIPELINE,
} from '../../shared/echart/chart-palette';
import { EChart } from '../../shared/echart/echart';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { alertParameter, alertPatient } from '../results/data-access/results.models';
import {
  AxisLabel,
  busyHours,
  formatMoney,
  formatWhole,
  heatmapOptions,
  meterLevel,
  MoneySeries,
  moneyOptions,
  onTimeGaugeOptions,
  rankedBarsOptions,
  sparklineOptions,
  visitsAreaOptions,
} from './dashboard-charts';
import type { EChartsCoreOption } from 'echarts/core';
import { DASHBOARD_PRESETS, DashboardPreset, localTimeZone, presetWindow } from './dashboard-period';
import { DashboardApi } from './data-access/dashboard.api';
import { DashboardOverview, PaymentMethodKey } from './data-access/dashboard.models';
import { StatTile } from './stat-tile';
import { onLabChanges } from '../../core/realtime/live-changes';

/** A "right now" tile: a count that links to the list it counts. */
interface NowTile {
  key: string;
  labelKey: string;
  icon: string;
  value: number;
  link: string;
  queryParams?: Record<string, string>;
  tone: 'neutral' | 'warning' | 'error';
  /** Money under the count — the unpaid balance. */
  amount?: number;
}

/** A figure for the window, drawn by `<app-stat-tile>`. */
interface KpiTile {
  key: string;
  label: string;
  icon: string;
  value: string;
  change: number | null;
  goodWhenUp: boolean;
  /** Its trend as an ECharts sparkline; null when the figure has no series. */
  chart: EChartsCoreOption | null;
  note?: string | null;
  accent: string;
}

/** One stage, method or doctor: a row with its own bar. */
interface Share {
  key: string;
  label: string;
  /** Already formatted. */
  shown: string;
  share: number;
  color: string;
}

/** Payment methods in a FIXED order, so each keeps its colour whichever are present. */
const METHOD_ORDER: readonly PaymentMethodKey[] = PAYMENT_METHOD_ORDER;

/** Sunday = 0, as the API's heatmap rows. Arabic weeks start on Saturday. */
const WEEK_ORDER: Record<string, readonly number[]> = {
  ar: [6, 0, 1, 2, 3, 4, 5],
  en: [0, 1, 2, 3, 4, 5, 6],
};

/** The turnaround level's words and icon — the gauge never says it with colour alone. */
const LEVEL = {
  good: { icon: 'circle-check', tone: 'text-success-700 dark:text-success-400' },
  warning: { icon: 'triangle-info', tone: 'text-warning-700 dark:text-warning-400' },
  critical: { icon: 'circle-error', tone: 'text-error-700 dark:text-error-400' },
} as const;

/** Text for a canvas: without the bidi control marks it cannot honour (LRM, RLM, ALM). */
const plainText = (value: string): string => value.replace(/[‎‏؜]/g, '');

const asPreset = (value: string | null): DashboardPreset =>
  DASHBOARD_PRESETS.includes(value as DashboardPreset) ? (value as DashboardPreset) : 'month';

/**
 * The lab's landing screen (`/`): the dashboard.
 *
 * ONE request — `GET /dashboard` — carries every figure below. The server
 * answers only the blocks this role may see (payments without `payments:view`
 * are simply absent), so each section here renders when its block is present,
 * never as a zero. Without `dashboard:view` the page is the greeting and the
 * alerts. The quick actions — a new visit, patient or expense — are in the
 * header, on every page (`core/layout/components/quick-actions`).
 *
 * The window and the branch live in the URL (`?period=` / `?branch=`), so a
 * reload or a shared link opens on the same view.
 */
@Component({
  selector: 'app-home-page',
  templateUrl: './home-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    ReactiveFormsModule,
    Icon,
    Loading,
    Btn,
    Alert,
    Select,
    Option,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    MoneyPipe,
    EChart,
    StatTile,
  ],
})
export class HomePage {
  protected readonly PERM = PERM;
  protected readonly alertPatient = alertPatient;
  protected readonly alertParameter = alertParameter;
  protected readonly presets = DASHBOARD_PRESETS;
  protected readonly formatWhole = formatWhole;
  protected readonly formatMoney = formatMoney;


  private readonly api = inject(DashboardApi);
  private readonly system = inject(SystemInitService);
  private readonly permissions = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly tz = localTimeZone();
  private readonly dark = darkModeSignal();
  protected readonly mode = computed<ChartMode>(() => (this.dark() ? 'dark' : 'light'));
  private readonly series = computed(() => SERIES[this.mode()]);

  /** The active bundle, read by every computed that translates, so a cold start does not keep raw keys. */
  private readonly bundle = toSignal(this.transloco.selectTranslation(), { initialValue: null });

  protected readonly canDashboard = computed(() => this.permissions.has(PERM.dashboardView));
  protected readonly canPickBranch = computed(() => this.permissions.has(PERM.branchesView));

  protected readonly preset = signal<DashboardPreset>(asPreset(this.route.snapshot.queryParamMap.get('period')));
  protected readonly branch = new FormControl<string | null>(this.route.snapshot.queryParamMap.get('branch') || null);
  private readonly branchId = toSignal(this.branch.valueChanges, { initialValue: this.branch.value });
  private readonly reloads = signal(0);
  /** The day's figures move with every PC's visits, results and payments — gathered, so a busy hour is not a reload a second. */
  private readonly live = onLabChanges(['visits', 'results', 'payments', 'alerts'], () => this.reloads.update((n) => n + 1), { quietMs: 3000 });

  protected readonly data = signal<DashboardOverview | null>(null);
  /**
   * Loading from the first paint where the dashboard will load: the request
   * starts a tick after the page draws, and without this the page showed an
   * empty space for that tick rather than the placeholder.
   */
  protected readonly loading = signal(this.canDashboard());
  protected readonly failed = signal(false);

  /** Alerts come from the badge the shell already keeps — no extra request. */
  protected readonly pendingAlerts = computed(() => this.system.pendingAlerts().slice(0, 5));
  /** Still reading them, with none to show yet — a placeholder, not "nothing pending". */
  protected readonly alertsLoading = computed(() => !!this.system.alertsLoading?.() && !this.system.pendingAlerts().length);

  protected readonly userName = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    return localize(user.name, this.lang.lang()) || user.username;
  });

  protected readonly labName = computed(() => {
    const tenant = this.auth.tenantInfo();
    return tenant ? localize(tenant.name, this.lang.lang()) || tenant.code : '';
  });

  private readonly query = computed(() => {
    this.reloads();
    const window = presetWindow(this.preset());
    return {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      tz: this.tz,
      branchId: this.branchId() || null,
    };
  });

  constructor() {
    toObservable(this.query)
      .pipe(
        filter(() => this.canDashboard()),
        // The previous figures stay on screen, dimmed, while the next arrive.
        tap(() => {
          this.loading.set(true);
          this.failed.set(false);
        }),
        switchMap((query) =>
          this.api.overview(query).pipe(
            catchError(() => {
              this.failed.set(true);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((overview) => {
        if (overview) this.data.set(overview);
        this.loading.set(false);
      });

    this.branch.valueChanges.pipe(takeUntilDestroyed()).subscribe((branch) => this.remember({ branch: branch || null }));
  }

  protected choosePreset(preset: DashboardPreset): void {
    this.preset.set(preset);
    this.remember({ period: preset });
  }

  protected refresh(): void {
    this.system.refreshAlerts();
    this.reloads.update((n) => n + 1);
  }

  protected pct(share: number): string {
    return `${Math.round(share * 1000) / 10}%`;
  }

  private remember(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  private tr(key: string, params?: Record<string, unknown>): string {
    this.bundle();
    return this.transloco.translate(key, params);
  }

  /** Latin digits in either language, as every figure in this app is printed. */
  private formatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    return new Intl.DateTimeFormat(`${this.lang.lang()}-u-nu-latn`, options);
  }

  // ── right now ──────────────────────────────────────────────────────────────

  protected readonly nowTiles = computed<NowTile[]>(() => {
    const now = this.data()?.now;
    if (!now) return [];
    const tiles: NowTile[] = [];
    if (now.awaitingCollection !== undefined) {
      tiles.push({
        key: 'pending', labelKey: 'lis.home.awaitingCollection', icon: 'biometric-device',
        value: now.awaitingCollection, link: '/visits', queryParams: { status: 'pending' }, tone: 'warning',
      });
    }
    if (now.inProgress !== undefined) {
      tiles.push({
        key: 'inProgress', labelKey: 'lis.home.inProgress', icon: 'in-progress',
        value: now.inProgress, link: '/visits', queryParams: { status: 'in_progress' }, tone: 'neutral',
      });
    }
    if (now.awaitingVerification !== undefined) {
      tiles.push({
        key: 'verification', labelKey: 'lis.home.awaitingVerification', icon: 'double-check',
        value: now.awaitingVerification, link: '/results/verification', tone: 'warning',
      });
    }
    if (now.openAlerts !== undefined) {
      tiles.push({
        key: 'alerts', labelKey: 'lis.home.openAlerts', icon: 'circle-error',
        // Reactive: acknowledging an alert updates the shell badge and this tile.
        value: this.system.pendingAlertsCount(), link: '/critical-alerts', tone: 'error',
      });
    }
    if (now.unpaid) {
      tiles.push({
        key: 'unpaid', labelKey: 'lis.home.unpaidInvoices', icon: 'bills',
        value: now.unpaid.count, amount: now.unpaid.amount, link: '/invoices', tone: 'neutral',
      });
    }
    return tiles;
  });

  // ── the window ─────────────────────────────────────────────────────────────

  /** Under each point of every time chart, and above it in the tooltip. */
  protected readonly axisLabels = computed<AxisLabel[]>(() => {
    const data = this.data();
    if (!data) return [];
    const monthly = data.range.bucket === 'month';
    const monthName = this.formatter({ month: 'short' });
    const long = this.formatter(monthly ? { month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' });
    return data.range.keys.map((key) => {
      const [year, month, day] = key.split('-').map(Number);
      const date = new Date(year, month - 1, day || 1);
      return {
        // Drawn on a canvas, which lays text out left to right: "31/8" built by
        // hand, because Arabic `Intl` puts an RLM inside it and the canvas then
        // prints "318/".
        short: monthly ? plainText(monthName.format(date)) : `${day}/${month}`,
        // Shown in HTML tooltips and tables, where the bidi marks do their job.
        long: long.format(date),
      };
    });
  });

  protected readonly kpis = computed<KpiTile[]>(() => {
    const data = this.data();
    if (!data) return [];
    const series = this.series();
    const mode = this.mode();
    const labels = this.axisLabels();
    const tiles: KpiTile[] = [];
    /** The tile's trend, drawn by ECharts like every chart on the page — none for a single point. */
    const spark = (values: readonly number[] | undefined, color: string, name: string, format: (v: number) => string) =>
      values && values.length > 1 ? sparklineOptions(mode, labels, values, color, name, format) : null;

    if (data.visits) {
      const label = this.tr('lis.home.dash.visits');
      tiles.push({
        key: 'visits', label, icon: 'calendar', value: formatWhole(data.visits.total),
        change: data.visits.change, goodWhenUp: true, accent: series[0],
        chart: spark(data.visits.series, series[0], label, formatWhole),
      });
    }
    if (data.patients) {
      const label = this.tr('lis.home.dash.newPatients');
      tiles.push({
        key: 'patients', label, icon: 'user-add', value: formatWhole(data.patients.total),
        change: data.patients.change, goodWhenUp: true, accent: series[4],
        chart: spark(data.patients.series, series[4], label, formatWhole),
        // A patient belongs to no branch: say so when the rest is narrowed to one.
        note: data.scope === 'tenant' ? null : this.tr('lis.home.dash.allBranches'),
      });
    }
    if (data.payments) {
      const label = this.tr('lis.home.dash.collected');
      tiles.push({
        key: 'collected', label, icon: 'money-in', value: formatMoney(data.payments.total),
        change: data.payments.change, goodWhenUp: true, accent: series[0],
        chart: spark(data.payments.series, series[0], label, formatMoney),
      });
    }
    if (data.invoices) {
      const label = this.tr('lis.home.dash.invoiced');
      tiles.push({
        key: 'invoiced', label, icon: 'bills', value: formatMoney(data.invoices.total),
        change: data.invoices.change, goodWhenUp: true, accent: series[2],
        chart: spark(data.invoices.series, series[2], label, formatMoney),
      });
    }
    if (data.expenses) {
      const label = this.tr('lis.home.dash.expenses');
      tiles.push({
        key: 'expenses', label, icon: 'money-out', value: formatMoney(data.expenses.total),
        // More spending is not good news.
        change: data.expenses.change, goodWhenUp: false, accent: series[1],
        chart: spark(data.expenses.series, series[1], label, formatMoney),
      });
    }
    if (data.payments && data.expenses) {
      const label = this.tr('lis.home.dash.net');
      const payments = data.payments.series;
      // Collected less spent, bucket by bucket — the same two series the money chart draws.
      const net = payments.map((value, i) => Math.round((value - (data.expenses?.series[i] ?? 0)) * 100) / 100);
      tiles.push({
        key: 'net', label, icon: 'wallet', value: formatMoney(data.payments.total - data.expenses.total),
        change: null, goodWhenUp: true, accent: series[3], note: this.tr('lis.home.dash.netHint'),
        chart: spark(net, series[3], label, formatMoney),
      });
    }
    return tiles;
  });

  protected readonly visitsChart = computed(() => {
    const visits = this.data()?.visits;
    return visits ? visitsAreaOptions(this.mode(), this.axisLabels(), visits.series, this.tr('lis.home.dash.visits')) : null;
  });

  /** Money in and out as columns, money billed as a line — each entity in its own fixed slot. */
  protected readonly moneySeries = computed<MoneySeries[]>(() => {
    const data = this.data();
    if (!data) return [];
    const series: MoneySeries[] = [];
    if (data.payments) series.push({ name: this.tr('lis.home.dash.collected'), values: data.payments.series, slot: 0, kind: 'bar' });
    if (data.expenses) series.push({ name: this.tr('lis.home.dash.expenses'), values: data.expenses.series, slot: 1, kind: 'bar' });
    if (data.invoices) series.push({ name: this.tr('lis.home.dash.invoiced'), values: data.invoices.series, slot: 2, kind: 'line' });
    return series;
  });

  protected readonly moneyChart = computed(() => {
    const series = this.moneySeries();
    return series.length ? moneyOptions(this.mode(), this.axisLabels(), series) : null;
  });

  /** Weekday rows in the reader's week, hour columns trimmed to the hours the lab is busy. */
  protected readonly heat = computed(() => {
    const visits = this.data()?.visits;
    if (!visits?.total) return null;
    const order = WEEK_ORDER[this.lang.lang()] ?? WEEK_ORDER['en'];
    const dayName = this.formatter({ weekday: 'short' });
    const hours = busyHours(visits.heatmap);
    // 1 January 2023 was a Sunday: day 0 of the API's rows.
    const rows = order.map((day) => ({
      name: plainText(dayName.format(new Date(2023, 0, 1 + day))),
      values: hours.map((hour) => visits.heatmap[day]?.[hour] ?? 0),
    }));
    return {
      rows,
      hours,
      height: rows.length * 38 + 36,
      options: heatmapOptions(this.mode(), rows, hours, this.tr('lis.home.dash.visitsUnit')),
    };
  });

  protected readonly topTests = computed(() => {
    const visits = this.data()?.visits;
    if (!visits?.topTests.length) return null;
    const rows = visits.topTests.map((test) => ({
      label: localize(test.name, this.lang.lang()) || test.code || '—',
      value: test.count,
      revenue: test.revenue,
    }));
    return {
      rows,
      height: rows.length * 36 + 12,
      options: rankedBarsOptions(this.mode(), rows, this.tr('lis.home.dash.orders'), this.tr('lis.home.dash.revenue')),
    };
  });

  /** Where this window's visits stand now, stage by stage, on the ordinal ramp. */
  protected readonly stages = computed<Share[]>(() => {
    const visits = this.data()?.visits;
    if (!visits?.total) return [];
    const ramp = ORDINAL[this.mode()];
    const byStatus = new Map(visits.byStatus.map((row) => [row.status, row.count]));
    return VISIT_PIPELINE.filter((status) => byStatus.get(status)).map((status) => {
      const count = byStatus.get(status)!;
      return {
        key: status,
        label: this.tr(`lis.visit.${status}`),
        shown: formatWhole(count),
        share: count / visits.total,
        // Position in the pipeline, not in the filtered list: "completed" is always the darkest.
        color: ramp[Math.min(VISIT_PIPELINE.indexOf(status), ramp.length - 1)],
      };
    });
  });

  protected readonly methods = computed<Share[]>(() => {
    const payments = this.data()?.payments;
    if (!payments?.total) return [];
    const colors = this.series();
    const byMethod = new Map(payments.byMethod.map((row) => [row.method, row.amount]));
    return METHOD_ORDER.filter((method) => byMethod.get(method)).map((method) => {
      const amount = byMethod.get(method)!;
      return {
        key: method,
        label: this.tr(`lis.paymentMethod.${method}`),
        shown: formatMoney(amount),
        share: amount / payments.total,
        color: colors[METHOD_ORDER.indexOf(method)],
      };
    });
  });

  protected readonly doctors = computed(() => {
    const visits = this.data()?.visits;
    if (!visits?.topDoctors.length) return [];
    const max = Math.max(...visits.topDoctors.map((doctor) => doctor.count));
    const color = this.series()[0];
    return visits.topDoctors.map((doctor, i) => {
      const typed = doctor.name?.trim() || '';
      return {
        key: `${doctor._id ?? i}`,
        // «ا.د» in front where the name has no title (`doctorTitle`).
        name: doctorTitle(typed) || '—',
        // The first letter after a title: "د. محمد" → "م".
        initial: typed.replace(/^(د\.|dr\.?)\s*/i, '').trim().charAt(0) || '—',
        shown: this.tr('lis.home.dash.visitsCount', { count: formatWhole(doctor.count) }),
        share: max ? doctor.count / max : 0,
        color,
      };
    });
  });

  /** On-time share as a gauge; the average and its level in words beside it. */
  protected readonly turnaround = computed(() => {
    const results = this.data()?.results;
    if (!results) return null;
    const t = results.turnaround;
    if (!t) return { verified: results.verified, hours: null, options: null, level: null, levelText: '' };
    // Multiplied first, so an exact half rounds the right way.
    const percent = Math.round(t.onTimeRate * 1000) / 10;
    const level = meterLevel(t.onTimeRate);
    return {
      verified: results.verified,
      hours: t.averageHours,
      options: onTimeGaugeOptions(this.mode(), percent, level, this.tr('lis.home.dash.onTimeCaption')),
      level: LEVEL[level],
      levelText: this.tr(`lis.home.dash.level.${level}`),
    };
  });
}
