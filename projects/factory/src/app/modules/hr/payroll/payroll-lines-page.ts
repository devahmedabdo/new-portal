import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Btn, Icon } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PayrollPeriodsApi } from '../data-access/hr.api';
import { EmployeePayrollRow, PayrollPeriodRow } from '../data-access/hr.models';

/**
 * One run's payslips (`/hr/payroll/:id`).
 *
 * READ-ONLY, and not for want of screens: a payslip is produced by the run and
 * replaced wholesale by a re-run, so a hand-edited one would be a number that
 * disagrees with the calculation meant to explain it. To change a payslip you
 * change what it is computed from — the salary, the attendance, a payroll input,
 * an advance — and process the period again, which only works while it is
 * unapproved.
 *
 * The advance and deduction breakdowns are rendered UNDER their totals rather
 * than hidden behind the row, because "Advance ADV-00001: 1000" reads very
 * differently from an unexplained 1000. Ad-hoc payroll inputs are deliberately
 * not itemised here — they are already listed by period on the inputs screen,
 * and two lists of the same thing is two lists to keep in step.
 */
@Component({
  selector: 'app-payroll-lines-page',
  templateUrl: './payroll-lines-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, DecimalPipe, Alert, Badge, Btn, Icon],
})
export class PayrollLinesPage {
  protected readonly loading = signal(true);
  protected readonly period = signal<PayrollPeriodRow | null>(null);
  protected readonly lines = signal<EmployeePayrollRow[]>([]);
  /** Which payslips have their breakdown open. */
  protected readonly expanded = signal<ReadonlySet<ObjectId>>(new Set());

  protected readonly totals = computed(() =>
    this.lines().reduce(
      (sum, line) => ({
        gross: sum.gross + line.grossSalary,
        net: sum.net + line.netSalary,
      }),
      { gross: 0, net: 0 },
    ),
  );

  private readonly api = inject(PayrollPeriodsApi);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const id = inject(ActivatedRoute).snapshot.paramMap.get('id') as ObjectId;

    this.api
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => this.period.set(row),
        error: () => this.period.set(null),
      });

    this.api
      .lines(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.lines.set(rows ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.lines.set([]);
          this.loading.set(false);
        },
      });
  }

  protected isOpen(line: EmployeePayrollRow): boolean {
    return this.expanded().has(line._id);
  }

  /** Only worth expanding when there is a schedule-driven figure to explain. */
  protected hasBreakdown(line: EmployeePayrollRow): boolean {
    return !!(line.advanceLines?.length || line.deductionLines?.length);
  }

  protected toggle(line: EmployeePayrollRow): void {
    this.expanded.update((open) => {
      const next = new Set(open);
      if (!next.delete(line._id)) next.add(line._id);
      return next;
    });
  }
}
