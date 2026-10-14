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
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Alert, Badge, Btn, Kpi, Loading } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { AccountingReportsApi } from '../data-access/accounting.api';
import { AccountingDashboard } from '../data-access/accounting.models';

/**
 * The accounting landing screen (`/accounting`).
 *
 * ONE CALL, ONE PICTURE — the same shape as `/hr/reports`. `dashboard` answers
 * the four questions somebody opens the books for: do they balance, what is the
 * position, what have the year and the month earned, and is anything still
 * waiting to be posted. The rows behind each figure live on their own route,
 * because each wants its own date range.
 *
 * So this page holds no tables. Every card is a headline and a way in.
 *
 * ## Two states this screen exists to catch
 *
 * **No fiscal year** (`calendar: null`) — the state of a fresh installation, and
 * one where *every* journal entry is refused with `noFiscalYearForDate`. The
 * card becomes a link to `/accounting/fiscal-years`, because nothing else in the
 * area works until a year exists.
 *
 * **The books do not balance** (`position.difference !== 0`) — shown in red
 * rather than thrown, because a non-zero difference is a thing an accountant
 * needs to SEE. The server reports it the same way, for the same reason.
 */
@Component({
  selector: 'app-accounting-overview-page',
  templateUrl: './accounting-overview-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    Kpi,
    Btn,
    Badge,
    Alert,
    Loading,
  ],
})
export class AccountingOverviewPage {
  protected readonly PERM = PERM;

  protected readonly data = signal<AccountingDashboard | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(AccountingReportsApi);
  private readonly permissions = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Which links to offer.
   *
   * A `computed`, because the permission store is a signal filled during
   * bootstrap: read into a plain object at construction it would be all-false
   * and never re-evaluate.
   */
  protected readonly can = computed(() => ({
    accounts: this.permissions.has(PERM.accountsView),
    years: this.permissions.has(PERM.fiscalYearsView),
    entries: this.permissions.has(PERM.journalEntriesView),
  }));

  /** Zero on healthy books; anything else is worth a red line, not an error. */
  protected readonly unbalanced = computed(
    () => (this.data()?.position.difference ?? 0) !== 0,
  );

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .dashboard()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }
}
