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
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import {
  Alert,
  Badge,
  Btn,
  Datepicker,
  Loading,
  Option,
  Select,
  TooltipDirective,
} from '@space/ui';
import { DatepickerService, provideDatepicker } from '@space/ui';

import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { REPORT_RANGES } from '../../../shared/report-ranges';

import { AccountingReportsApi } from '../data-access/accounting.api';
import { TrialBalance, TrialBalanceRow } from '../data-access/accounting.models';

/**
 * The trial balance (`/accounting/reports/trial-balance`).
 *
 * ## The whole chart, indented, zero rows included
 *
 * A trial balance is read as a document: an account missing from it reads as one
 * that does not exist rather than one that did not move. The *hide unused rows*
 * toggle is there for the short version, and it is off by default for that
 * reason.
 *
 * Group rows carry the sum of the leaves beneath them and are rendered in
 * medium weight at their own indent. **Their figures are never added to the
 * total** — the footer is the server's `totals`, which is over leaves only,
 * because adding a group's rolled-up figure to its children's counts the same
 * money twice.
 *
 * ## `difference` is shown, not thrown
 *
 * Zero on healthy books. When it is not zero the footer turns red and the screen
 * still renders every row — an error page would hide the one thing an accountant
 * opened this to find.
 *
 * ## A row is a link
 *
 * Clicking a leaf opens its ledger, which is the natural next question: this
 * account moved 320,000 — on what?
 */
@Component({
  selector: 'app-trial-balance-page',
  templateUrl: './trial-balance-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    // Page-scoped: the provider sets the config, and without a page-scoped
    // service the picker resolves the ROOT one and shows the shipped list.
    provideDatepicker({ ranges: REPORT_RANGES }),
    DatepickerService,
  ],
  imports: [
    FilterPanel,
    TooltipDirective,
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DecimalPipe,
    LocalizedPipe,
    Datepicker,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Loading,
  ],
})
export class TrialBalancePage {
  protected readonly report = signal<TrialBalance | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly hideUnused = signal(false);

  private readonly api = inject(AccountingReportsApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The range. Empty means "everything ever posted", which is the correct
   * default for a trial balance — a cumulative statement, unlike an income
   * statement.
   */
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly filters = this.fb.group({
    /**
     * The period, as ONE value: `{ from, to }`.
     *
     * The picker is in range mode and writes both keys together, so the two can
     * never be half-set — which is what a pair of single pickers allowed, and
     * what made "from is after to" a state the screen had to think about.
     *
     * `null` when nothing is chosen, never `{ from: '', to: '' }`: the picker
     * reads a falsy value as "no range" and would otherwise render two Invalid
     * Dates.
     */
    range: this.fb.control<{ from?: string; to?: string } | null>(null),
    /** Empty means every entry, INCLUDING those carrying no department. */
    departmentId: '',
  });

  /**
   * How many filters are set. Drives the panel's badge and its Reset.
   *
   * A range counts as ONE, because it is one control and one decision — two
   * would make the badge read "2 filters" after a single click on "this month".
   *
   * Mirrored through `valueChanges` — see the constructor — rather than read
   * from `getRawValue()` inside the `computed`: that call is not a signal read,
   * so the computed would memoise on nothing and the badge would show the count
   * the page opened with, for ever.
   */
  private readonly filterValue = signal(this.filters.getRawValue());

  protected readonly applied = computed(() => {
    const v = this.filterValue() as any;
    return [v.range?.from || v.range?.to, v.departmentId].filter(Boolean).length;
  });

  protected readonly rows = computed<TrialBalanceRow[]>(() => {
    const rows = this.report()?.rows ?? [];
    return this.hideUnused()
      ? rows.filter((row) => row.debit !== 0 || row.credit !== 0)
      : rows;
  });

  protected readonly unbalanced = computed(
    () => (this.report()?.totals.difference ?? 0) !== 0,
  );

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filterValue.set(this.filters.getRawValue()));

    this.load();
  }

  protected load(): void {
    const { range, departmentId } = this.filters.getRawValue();
    const from = range?.from;
    const to = range?.to;
    this.loading.set(true);

    this.api
      .trialBalance({
        from: from || undefined,
        to: to || undefined,
        departmentId: departmentId || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => {
          this.report.set(report);
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected clear(): void {
    this.filters.setValue({ range: null, departmentId: '' });
    this.load();
  }

  /** A heading has no lines of its own, so it has no statement to open. */
  protected openLedger(row: TrialBalanceRow): void {
    if (row.isGroup) return;
    void this.router.navigate(['/accounting/reports/ledger', row.accountId], {
      queryParams: this.rangeParams(),
    });
  }

  private rangeParams(): Record<string, string> {
    const { range, departmentId } = this.filters.getRawValue();
    const from = range?.from;
    const to = range?.to;
    return {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      // Carried into the drill-through as well: a ledger opened from a
      // departmental balance must show the SAME entries the figure came from.
      ...(departmentId ? { departmentId } : {}),
    };
  }
}
