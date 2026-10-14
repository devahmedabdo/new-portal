import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { Alert, Btn, Kpi, Loading, SaControl } from '@space/ui';


import { HrReportsApi } from '../data-access/hr.api';
import { PayrollByDepartmentReport } from '../data-access/hr.models';
import { nameOf } from './name-of';
import { Chart } from '../../../shared/chart/chart';
import { ChartData } from '../../../shared/chart/chart.models';

/** `YYYY-MM` for the current month. */
function thisPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * A month's payroll by cost centre (`/hr/reports/payroll`).
 *
 * BUILT FROM THE PAYSLIPS, not from salaries — so it reports what was actually
 * computed for that month, snapshots and all, rather than what the employees are
 * paid today. A month whose run has not been processed has no payslips and so
 * reports nothing, which is the honest answer rather than a zero.
 *
 * `deductions` is everything withheld together: a cost-centre view wants one
 * figure, and the four columns behind it (deductions, advances, absence, tax)
 * belong on the payslip.
 */
@Component({
  selector: 'app-payroll-report-page',
  templateUrl: './payroll-report-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DecimalPipe,
    LocalizedPipe,
    SaControl,
    Kpi,
    Btn,
    Alert,
    Loading,
    Chart,
  ],
})
export class PayrollReportPage {

  protected readonly report = signal<PayrollByDepartmentReport | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(HrReportsApi);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filters = this.fb.group({
    period: this.fb.control(thisPeriod()),
  });

  /** Net per department, biggest first — the figure that left the account. */
  /** Net pay per department, largest first. See the headcount chart's note. */
  protected readonly chart = computed<ChartData | null>(() => {
    const rows = [...(this.report()?.rows ?? [])]
      .filter((row) => row.net > 0)
      .sort((a, b) => b.net - a.net);

    if (!rows.length) return null;

    return {
      categories: rows.map((row) =>
        nameOf(
          row.departmentName,
          this.lang.lang(),
          this.transloco.translate('factory.reports.noDepartment'),
        ),
      ),
      series: [
        {
          name: this.transloco.translate('factory.payrollPeriods.fields.net'),
          data: rows.map((row) => row.net),
        },
      ],
    };
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    const period = this.filters.getRawValue().period.trim();
    if (!period) return;

    this.loading.set(true);
    this.api
      .payrollByDepartment(period)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.report.set(result);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(this.report() === null);
        },
      });
  }
}
