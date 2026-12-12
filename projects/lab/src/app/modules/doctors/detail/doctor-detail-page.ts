import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { doctorTitle } from '@lab-shared/models';
import { ApiError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  BreadcrumbProvider,
  Btn,
  Card,
  Kpi,
  Loading,
  Option,
  PageHeadActions,
  Select,
} from '@space/ui';
import { catchError, combineLatest, distinctUntilChanged, filter, map, of, switchMap, tap } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { EChart } from '../../../shared/echart/echart';
import { darkModeSignal } from '../../../shared/echart/chart-palette';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import {
  AxisLabel,
  MoneySeries,
  countColumnsOptions,
  formatMoney,
  moneyOptions,
  rankedBarsOptions,
} from '../../home/dashboard-charts';
import { localTimeZone, presetWindow } from '../../home/dashboard-period';
import { DoctorsApi } from '../data-access/doctors.api';
import { DoctorPeriod, DoctorReferrals, DoctorStats } from '../data-access/doctors.models';
import { DoctorFormModal } from '../doctor-form-modal';

/** The periods the page offers; the last twelve months is the server's own default. */
export const DOCTOR_PERIODS = ['last12', 'thisYear', 'quarter', 'thisMonth', 'lastMonth'] as const;
export type DoctorPeriodKey = (typeof DOCTOR_PERIODS)[number];

/** The instants and zone a period names — local midnight to the midnight after today. */
export function doctorPeriod(key: DoctorPeriodKey, now: Date = new Date(), tz = localTimeZone()): DoctorPeriod {
  const window =
    key === 'last12'
      ? { from: new Date(now.getFullYear(), now.getMonth() - 11, 1), to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) }
      : presetWindow(key, now);
  return { from: window.from.toISOString(), to: window.to.toISOString(), tz };
}

/** Bidi marks the date formatter adds, which a chart axis would print. */
const plainText = (value: string): string => value.replace(/[‎‏؜]/g, '');

const REFERRALS_PAGE = 10;

/**
 * One referring doctor: how many visits and patients he sends, what they were
 * billed and what he earns — over a period, month by month, the tests he orders
 * most, and every visit he referred with its commission.
 *
 * Commission is the rate each visit was REGISTERED at (snapshotted then), times
 * its invoice after discount and before tax; a cancelled visit counts nowhere.
 * Money is the server's to give: without `invoices:view` it sends counts only,
 * and the page draws counts only.
 */
@Component({
  selector: 'app-doctor-detail-page',
  templateUrl: './doctor-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    RouterLink,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    MoneyPipe,
    Alert,
    Badge,
    Btn,
    Card,
    Kpi,
    Loading,
    Option,
    Select,
    PageHeadActions,
    EChart,
    StatusBadge,
  ],
  providers: [...provideModal()],
})
export class DoctorDetailPage {
  protected readonly PERM = PERM;
  protected readonly periods = DOCTOR_PERIODS;

  private readonly api = inject(DoctorsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly modals = inject(ModalService);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);
  private readonly breadcrumb = inject(BreadcrumbProvider);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dark = darkModeSignal();

  protected readonly periodKey = signal<DoctorPeriodKey>('last12');
  private readonly reloads = signal(0);
  protected readonly referralsPage = signal(1);

  protected readonly stats = signal<DoctorStats | null>(null);
  protected readonly referrals = signal<DoctorReferrals | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  /** The id in the URL — read as a stream: the router reuses this page for another doctor. */
  private readonly id$ = this.route.paramMap.pipe(
    map((params) => params.get('id')),
    filter((id): id is string => !!id),
    distinctUntilChanged(),
  );

  protected readonly money = computed(() => this.stats()?.money ?? false);

  /**
   * His assistant's money is drawn while their commission is on, or while the
   * period holds something they earned (switched off since) — money only.
   */
  protected readonly showAssistant = computed(() => {
    const stats = this.stats();
    if (!stats?.money) return false;
    return !!stats.doctor.assistantCommissionEnabled || (stats.totals.assistantCommission ?? 0) > 0;
  });

  /** «2%» or «10 ج.م / visit» — how his assistant is paid now. */
  protected readonly assistantTerms = computed(() => {
    const doctor = this.stats()?.doctor;
    if (!doctor?.assistantCommissionEnabled) return '';
    const value = doctor.assistantCommissionValue ?? 0;
    return doctor.assistantCommissionType === 'fixed'
      ? this.transloco.translate('lis.doctors.assistant.perVisit', { amount: formatMoney(value) })
      : `${value}%`;
  });
  private readonly mode = computed(() => (this.dark() ? 'dark' : 'light'));

  /** The period's months on the axis: "Sep 26", with the full name in the tooltip. */
  protected readonly axisLabels = computed<AxisLabel[]>(() => {
    const months = this.stats()?.monthly ?? [];
    const locale = this.lang.lang() === 'ar' ? 'ar-EG' : 'en-GB';
    const short = new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' });
    const long = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
    return months.map(({ month }) => {
      const [year, m] = month.split('-').map(Number);
      const date = new Date(year, m - 1, 1);
      return { short: plainText(short.format(date)), long: long.format(date) };
    });
  });

  protected readonly referralsChart = computed(() => {
    const stats = this.stats();
    if (!stats?.monthly.length) return null;
    return countColumnsOptions(this.mode(), this.axisLabels(), stats.monthly.map((m) => m.visits), this.tr('lis.doctors.detail.referrals'));
  });

  /** Billed as columns, his commission as a line — only for a caller who sees money. */
  protected readonly moneyChart = computed(() => {
    const stats = this.stats();
    if (!stats?.money || !stats.monthly.length) return null;
    const series: MoneySeries[] = [
      { name: this.tr('lis.doctors.detail.billed'), values: stats.monthly.map((m) => m.billed ?? 0), slot: 1, kind: 'bar' },
      { name: this.tr('lis.doctors.detail.commission'), values: stats.monthly.map((m) => m.commission ?? 0), slot: 0, kind: 'line' },
      ...(this.showAssistant()
        ? [
            {
              name: this.tr('lis.doctors.assistant.commission'),
              values: stats.monthly.map((m) => m.assistantCommission ?? 0),
              slot: 3,
              kind: 'line' as const,
            },
          ]
        : []),
    ];
    return moneyOptions(this.mode(), this.axisLabels(), series);
  });

  protected readonly topTestsChart = computed(() => {
    const tests = this.stats()?.topTests ?? [];
    if (!tests.length) return null;
    const lang = this.lang.lang() as 'ar' | 'en';
    const bars = tests.map((test) => ({ label: (test.name ? localize(test.name, lang) : '') || test.code || '—', value: test.count }));
    return {
      options: rankedBarsOptions(this.mode(), bars, this.tr('lis.doctors.detail.ordered'), ''),
      height: Math.max(120, bars.length * 34 + 16),
    };
  });

  protected readonly referralPages = computed(() => {
    const page = this.referrals()?.pagination;
    return page ? Math.max(1, Math.ceil(page.total / page.per)) : 1;
  });

  constructor() {
    const period$ = toObservable(computed(() => ({ key: this.periodKey(), reload: this.reloads() })));

    combineLatest([this.id$, period$])
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(([id, { key }]) =>
          this.api.stats(id, doctorPeriod(key)).pipe(
            catchError((error: unknown) => {
              this.error.set(error instanceof ApiError ? error.message : this.tr('common.loadError'));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((stats) => {
        this.stats.set(stats);
        this.loading.set(false);
        if (stats) this.breadcrumb.dynamicLabel.set(doctorTitle(stats.doctor.name));
      });

    const referrals$ = toObservable(computed(() => ({ key: this.periodKey(), page: this.referralsPage(), reload: this.reloads() })));
    combineLatest([this.id$, referrals$])
      .pipe(
        switchMap(([id, { key, page }]) =>
          this.api.referrals(id, doctorPeriod(key), page, REFERRALS_PAGE).pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((referrals) => this.referrals.set(referrals));
  }

  protected setPeriod(key: DoctorPeriodKey): void {
    this.referralsPage.set(1);
    this.periodKey.set(key);
  }

  protected turnPage(step: number): void {
    const next = Math.min(Math.max(1, this.referralsPage() + step), this.referralPages());
    this.referralsPage.set(next);
  }

  /** His details and commission — the same form as the list's; the page reads itself again after. */
  protected edit(): void {
    const id = this.stats()?.doctor._id;
    if (!id) return;
    this.modals
      .open(DoctorFormModal, { data: { value: id } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.reloads.update((n) => n + 1);
      });
  }

  protected formatMoney(value: number | undefined): string {
    return formatMoney(value ?? 0);
  }

  private tr(key: string): string {
    return this.transloco.translate(key);
  }
}
