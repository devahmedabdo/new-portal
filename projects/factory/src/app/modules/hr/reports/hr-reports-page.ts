import { DatePipe, DecimalPipe } from '@angular/common';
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
import { TranslocoDirective } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Alert, Badge, Btn, Kpi, Loading, SaControl } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { HrReportsApi } from '../data-access/hr.api';
import { HrDashboard, expiryColor } from '../data-access/hr.models';

/** `YYYY-MM` for the current month. */
function thisPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * HR reports (`/hr/reports`) — the landing screen, and only that.
 *
 * ONE CALL, ONE PICTURE. `/hr-reports/dashboard` answers the four questions a
 * manager opens this for — how many people, how much leave is owed, what is
 * expiring, what the month cost — as TOTALS. The rows behind each of those live
 * on their own route, because each is guarded on a different permission and each
 * wants filters the others do not: a year and a department for the liability, a
 * period for payroll, none at all for headcount. One page carrying all of them
 * meant a filter row where only some controls applied to what you were reading.
 *
 * So this page holds no tables. Every card is a headline and a way in.
 *
 * THE ROUTE IS GUARDED ON `erp_employees:view`, which is what the dashboard
 * endpoint itself requires — there is deliberately no `reports:*` code, because
 * a separate report permission would be a way to see salary totals without
 * holding `erp_employee_payrolls:view`. A user without the payroll code gets a
 * dashboard whose payroll block the server declines to fill, and no link to a
 * route that would refuse them.
 */
@Component({
  selector: 'app-hr-reports-page',
  templateUrl: './hr-reports-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    SaControl,
    Kpi,
    Btn,
    Badge,
    Alert,
    Loading,
  ],
})
export class HrReportsPage {
  protected readonly PERM = PERM;
  protected readonly expiryColor = expiryColor;

  protected readonly loading = signal(true);
  protected readonly data = signal<HrDashboard | null>(null);
  protected readonly loadFailed = signal(false);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(HrReportsApi);
  private readonly permissions = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The two inputs the dashboard itself takes. Everything else a report needs
   * belongs to that report's own screen.
   */
  protected readonly filters = this.fb.group({
    year: this.fb.control<number | string>(new Date().getFullYear()),
    period: this.fb.control(thisPeriod()),
  });

  /**
   * Which detail routes to offer.
   *
   * A `computed`, because `PermissionsStore` is a signal filled during bootstrap
   * — read as plain fields these would all be false and every link would be
   * hidden for good.
   */
  protected readonly can = computed(() => ({
    headcount: this.permissions.has(PERM.employeesView),
    liability: this.permissions.has(PERM.leaveBalancesView),
    payroll: this.permissions.has(PERM.employeePayrollsView),
    documents: this.permissions.has(PERM.employeeDocumentsView),
  }));

  constructor() {
    this.load();
  }

  protected load(): void {
    const { year, period } = this.filters.getRawValue();
    const parsed = Number(year);

    this.loading.set(true);
    this.api
      .dashboard(
        Number.isFinite(parsed) ? Math.trunc(parsed) : new Date().getFullYear(),
        period.trim() || undefined,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.data.set(result);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(this.data() === null);
        },
      });
  }
}
