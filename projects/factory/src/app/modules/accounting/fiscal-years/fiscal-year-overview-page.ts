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
import { tap } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Badge, Btn, Kpi, Loading, ToastService, TooltipDirective } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { FiscalYearsApi } from '../data-access/accounting.api';
import {
  FiscalPeriodOverview,
  FiscalYearOverview,
  periodOf,
} from '../data-access/accounting.models';
import { StatusBadge } from '../../../shared/status-badge/status-badge';

/**
 * One fiscal year and its months (`/accounting/fiscal-years/:id`) — the closing
 * screen.
 *
 * This is where the lock that matters day to day lives. A year stays open all
 * year while each month is closed a few days after it ends, so a correction to
 * March cannot appear after March's numbers went out.
 *
 * ## Closing is refused over an unposted draft, and that refusal is useful
 *
 * The server will not close a period that still holds a draft: closing over one
 * strands it — it can never be posted afterwards, and nobody looking at the
 * month would see it. So a failed close does not just show the message; it
 * offers the drafts, filtered to that month, because posting or deleting them is
 * the only way forward.
 *
 * ## A month reopens, a year never does
 *
 * *Reopen* sits beside every closed month, guarded on the same `close` code. The
 * year's own *Close year* button carries a heavier confirmation and says
 * plainly that there is no undo — because there is not, deliberately: a closed
 * year is the point at which the numbers were reported, and the correction for a
 * reported year is an entry in the current one.
 */
@Component({
  selector: 'app-fiscal-year-overview-page',
  templateUrl: './fiscal-year-overview-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    HasPermDirective,
    TooltipDirective,
    Btn,
    Badge,
    Kpi,
    Alert,
    Loading,
    StatusBadge,
  ],
})
export class FiscalYearOverviewPage {
  /**
   * From the route: `/accounting/fiscal-years/:id`.
   *
   * Read off `ActivatedRoute`, not through a signal input: this app's
   * `provideRouter` has no `withComponentInputBinding()`, so a route param
   * never reaches an `input()` — the component renders with the input unset and
   * `input.required` throws NG0950 before anything loads. Every other screen
   * here reads the route the same way.
   */
  private readonly id = signal<ObjectId>('');

  protected readonly PERM = PERM;

  protected readonly data = signal<FiscalYearOverview | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  /** The period a close/reopen is in flight for, so only its button spins. */
  protected readonly busyPeriod = signal<string | null>(null);

  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(FiscalYearsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** `YYYY-MM` for today — the month the user is most likely to be closing. */
  protected readonly currentPeriod = periodOf(new Date());

  protected readonly totals = computed(() => {
    const periods = this.data()?.periods ?? [];
    return {
      closed: periods.filter((p) => p.isClosed).length,
      open: periods.filter((p) => !p.isClosed).length,
      entries: periods.reduce((sum, p) => sum + p.entries, 0),
      // The debit total of everything posted in the year. One side is enough:
      // a posted entry balances, so its debits ARE the money that moved.
      posted: periods.reduce((sum, p) => sum + p.total, 0),
    };
  });

  protected readonly isClosedYear = computed(
    () => this.data()?.year.yearStatus === 'closed',
  );

  constructor() {
    // The param, not a snapshot of it: navigating from one year to another
    // reuses this component, and a snapshot would keep showing the first.
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.id.set(params.get('id') ?? '');
        if (this.id()) this.load();
      });
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .overview(this.id())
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

  /** Where the month's entries are — the register, filtered to that period. */
  protected openEntries(period: FiscalPeriodOverview): void {
    void this.router.navigate(['/accounting/journal-entries'], {
      queryParams: { 'f.period': period.period },
    });
  }

  protected close(period: FiscalPeriodOverview): void {
    let refused = false;

    void this.confirm
      .ask({
        titleKey: 'factory.fiscalYears.closePeriodTitle',
        messageKey: 'factory.fiscalYears.closePeriodMessage',
        color: 'warning',
        confirmKey: 'factory.fiscalYears.closePeriod',
        action: () =>
          this.api.closePeriod(this.id(), period.period).pipe(
            tap({ error: () => (refused = true) }),
            takeUntilDestroyed(this.destroyRef),
          ),
      })
      .then((done) => {
        if (done) {
          this.toaster.show({
            icon: 'lock',
            message: this.transloco.translate('factory.fiscalYears.periodClosed', {
              period: period.period,
            }),
            type: 'success',
          });
          this.load();
          return;
        }

        /*
         * The way out, kept — and now offered at the right moment.
         *
         * The dialog holds the reason until the user dismisses it, so this runs
         * once they HAVE read it. `refused` separates that from a plain cancel:
         * somebody who backed out was not blocked by anything and should not be
         * shown a list of drafts.
         */
        if (refused) this.offerDrafts(period);
      });
  }

  protected reopen(period: FiscalPeriodOverview): void {
    void this.confirm
      .ask({
        titleKey: 'factory.fiscalYears.reopenPeriodTitle',
        messageKey: 'factory.fiscalYears.reopenPeriodMessage',
        color: 'warning',
        confirmKey: 'factory.fiscalYears.reopenPeriod',
        action: () =>
          this.api
            .reopenPeriod(this.id(), period.period)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'unlock',
          message: this.transloco.translate('factory.fiscalYears.periodReopened', {
            period: period.period,
          }),
          type: 'success',
        });
        this.load();
      });
  }

  /**
   * Close the whole year. There is no counterpart.
   *
   * The confirmation says so, because the API offers no reopen and no screen
   * should imply otherwise.
   */
  protected closeYear(): void {
    void this.confirm
      .ask({
        titleKey: 'factory.fiscalYears.closeYearTitle',
        messageKey: 'factory.fiscalYears.closeYearMessage',
        color: 'error',
        confirmKey: 'factory.fiscalYears.closeYear',
        action: () =>
          this.api
            .closeYear(this.id())
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'lock',
          message: this.transloco.translate('factory.fiscalYears.yearClosed'),
          type: 'success',
        });
        this.load();
      });
  }

  private offerDrafts(period: FiscalPeriodOverview): void {
    void this.confirm
      .ask({
        titleKey: 'factory.fiscalYears.blockedByDraftsTitle',
        messageKey: 'factory.fiscalYears.blockedByDraftsMessage',
        color: 'warning',
        confirmKey: 'factory.fiscalYears.showDrafts',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/accounting/journal-entries'], {
          queryParams: { 'f.period': period.period, 'f.entryStatus': 'draft' },
        });
      });
  }
}
