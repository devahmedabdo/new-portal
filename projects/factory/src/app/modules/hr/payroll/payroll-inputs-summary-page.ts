import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PayrollInputsApi } from '../data-access/hr.api';
import { PayrollInputSummary } from '../data-access/hr.models';
import { currentPeriod } from './payroll-inputs-page';

/**
 * The money half of a payroll run (`/hr/payroll-inputs/summary`) — per-employee
 * earnings and deductions for one month. Pair it with the attendance summary for
 * the hours half.
 *
 * `net` IS AN ADJUSTMENT TO PAY, NOT THE PAY ITSELF, and it may be negative —
 * an employee whose advance exceeds their bonuses has a net deduction for the
 * month. That is a real outcome, so it is shown rather than clamped, and the
 * screen says what the figure is so nobody reads it as a payslip.
 *
 * An employee with no lines in the period does not appear at all.
 */
@Component({
  selector: 'app-payroll-inputs-summary-page',
  templateUrl: './payroll-inputs-summary-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, DecimalPipe, SaControl, Select, Option, Btn, Alert],
})
export class PayrollInputsSummaryPage {
  protected readonly loading = signal(false);
  protected readonly summary = signal<PayrollInputSummary | null>(null);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(PayrollInputsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filters = this.fb.group({
    period: this.fb.control(currentPeriod()),
    departmentId: this.fb.control<ObjectId | null>(null),
    employeeId: this.fb.control<ObjectId | null>(null),
  });

  protected run(): void {
    const { period, departmentId, employeeId } = this.filters.getRawValue();
    if (!period.trim()) return;

    this.loading.set(true);
    this.api
      // `employeeId` wins over `departmentId` server-side, so only one is sent.
      .summary(period.trim(), {
        employeeId: employeeId ?? undefined,
        departmentId: departmentId ?? undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.summary.set(result);
          this.loading.set(false);
        },
        error: () => {
          this.summary.set(null);
          this.loading.set(false);
        },
      });
  }
}
