import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Card, Loading } from '@space/ui';

import { ObjectId } from '../../../../core/models/erp.models';
import { EmployeePayrollsApi } from '../../data-access/hr.api';
import { EmployeePayrollRow } from '../../data-access/hr.models';

/**
 * This person's payslips, newest month first.
 *
 * READ-ONLY, and not because the screen is unfinished: a payslip line is
 * produced by `POST /payroll-periods/:id/process` and never typed. The catalogue
 * grants `erp_employee_payrolls:view` and nothing else, so there is no write
 * this tab could offer even if it wanted to.
 *
 * Every figure on a payslip is a SNAPSHOT — salary, job, attendance totals — so
 * a raise does not re-price a past month, and a payslip here may legitimately
 * disagree with the employee's current record. `netSalary` may be negative: an
 * advance instalment can exceed a short month's pay.
 */
@Component({
  selector: 'app-employee-payroll-tab',
  templateUrl: './employee-payroll-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DecimalPipe, RouterLink, Card, Btn, Alert, Loading],
})
export class EmployeePayrollTab implements OnInit {
  readonly employeeId = input.required<ObjectId>();

  protected readonly rows = signal<EmployeePayrollRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  /** The year to date, from the payslips that exist rather than from salary. */
  protected readonly totals = computed(() =>
    this.rows().reduce(
      (acc, row) => ({
        gross: acc.gross + (row.grossSalary ?? 0),
        net: acc.net + (row.netSalary ?? 0),
        deductions:
          acc.deductions +
          (row.deductions ?? 0) +
          (row.advances ?? 0) +
          (row.absenceDeduction ?? 0) +
          (row.tax ?? 0),
      }),
      { gross: 0, net: 0, deductions: 0 },
    ),
  );

  private readonly api = inject(EmployeePayrollsApi);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Loaded here rather than in the constructor: `employeeId` is an
   * `input.required`, and a required input is not readable while the component
   * is being constructed (NG0950). `ngOnInit` is the first hook that runs with
   * the inputs bound.
   *
   * Runs once per opening: `render_if_active` builds a tab's body when it is
   * opened and discards it when another tab is, so reopening this one fetches
   * again — which is what makes the panel show current data rather than
   * whatever it held when the profile was first loaded.
   */
  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .forEmployee(this.employeeId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  /** Everything withheld, as one figure — the payslip's own four columns. */
  protected withheld(row: EmployeePayrollRow): number {
    return (
      (row.deductions ?? 0) +
      (row.advances ?? 0) +
      (row.absenceDeduction ?? 0) +
      (row.tax ?? 0)
    );
  }
}
