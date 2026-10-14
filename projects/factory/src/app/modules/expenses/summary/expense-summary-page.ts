import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import {
  Alert,
  Btn,
  Datepicker,
  Kpi,
  Loading,
  Option,
  Select,
  TooltipDirective,
} from '@space/ui';
import { DatepickerService, provideDatepicker } from '@space/ui';

import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { REPORT_RANGES } from '../../../shared/report-ranges';

import { PERM } from '../../../core/permissions/perm-keys';
import { ExpensesApi } from '../data-access/expenses.api';
import {
  EXPENSE_GROUP_BY,
  ExpenseGroupBy,
  ExpenseSummary,
  ExpenseSummaryRow,
} from '../data-access/expenses.models';

/** The window a report opens on: this month so far. */
function startOfMonth(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    .toISOString()
    .slice(0, 10);
}

/**
 * What was spent, and on what (`/expenses/summary`).
 *
 * ## One endpoint, three groupings
 *
 * Category, department and payee are the same aggregation with one group key
 * changed, so they are one screen with a selector rather than three reports.
 * Three copies would eventually disagree about what counts — which is how a
 * dashboard ends up contradicting a cost sheet about one batch.
 *
 * ## Both dates are REQUIRED, and the server insists
 *
 * Unlike the trial balance, which is cumulative and correctly defaults to
 * everything ever posted, this is a window report. An unbounded `from` scans
 * every voucher the factory has ever written, and a `to` defaulting to now
 * gives a different answer each time the same report is run — a figure nobody
 * can check twice. So the screen opens on this month and never sends a half-open
 * range.
 *
 * ## It reads the VOUCHERS, not the ledger
 *
 * Two consequences worth saying on the screen rather than burying here:
 *
 *  - **Recoverable tax is excluded.** It is an asset the factory will reclaim,
 *    not a cost, and the expense accounts in the ledger never saw it either.
 *  - **A figure typed straight into a manual journal entry will not appear.**
 *    This report owns the BREAKDOWN; the trial balance and the income statement
 *    own the TOTAL. They are allowed to differ, and when they do it is because
 *    somebody posted to an expense account by hand.
 *
 * ## Null is a real value in two places
 *
 * `share` is `null` when the window is empty — a share of nothing is undefined,
 * not zero — and a `groupId` of `null` on a department slice is the ordinary
 * "no department was named". Both render, neither is dropped.
 */
@Component({
  selector: 'app-expense-summary-page',
  templateUrl: './expense-summary-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    // Page-scoped: without a page-scoped service the picker resolves the ROOT
    // one and goes on showing the shipped day-scale list.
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
    Kpi,
    Alert,
    Loading,
  ],
})
export class ExpenseSummaryPage {
  protected readonly PERM = PERM;
  protected readonly groupings = EXPENSE_GROUP_BY;

  private readonly api = inject(ExpensesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly report = signal<ExpenseSummary | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  /**
   * The window and the slice.
   *
   * Seeded in the SAME shape the picker emits (`yyyy-MM-dd`), never
   * `toISOString()` — a form must be able to load what it would itself save.
   */
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly filters = this.fb.group({
    /**
     * The period, as ONE value: `{ from, to }`.
     *
     * Both ends are required here — `load()` returns early without them, and
     * the server refuses an unbounded window — which is exactly why this is one
     * control and not two. A pair let somebody clear a single end and get a
     * silent no-op with nothing on screen saying which end was missing.
     */
    range: this.fb.control<{ from?: string; to?: string } | null>({
      from: startOfMonth(),
      to: new Date().toISOString().slice(0, 10),
    }),
    groupBy: 'category' as ExpenseGroupBy,
  });

  /**
   * How many filters are set. Drives the panel's badge and its Reset.
   *
   * A range counts as ONE — it is one control and one decision. Mirrored
   * through `valueChanges` rather than read from `getRawValue()` inside the
   * computed: that call is not a signal read, so the computed would memoise on
   * nothing and the badge would show the count the page opened with for ever.
   */
  private readonly filterValue = signal(this.filters.getRawValue());

  protected readonly applied = computed(() => {
    const v = this.filterValue();
    return [v.range?.from || v.range?.to, v.groupBy !== 'category'].filter(
      Boolean,
    ).length;
  });

  protected readonly rows = computed<ExpenseSummaryRow[]>(
    () => this.report()?.rows ?? [],
  );

  protected readonly total = computed(() => this.report()?.total ?? 0);

  /** The biggest row, for the bar widths. Zero when there is nothing. */
  protected readonly largest = computed(() =>
    this.rows().reduce((max, row) => Math.max(max, Number(row.amount) || 0), 0),
  );

  /**
   * A window somebody half-cleared. The server would refuse it.
   *
   * Much harder to reach now that the period is one control rather than two —
   * a range picker writes both keys or neither — but still possible by clearing
   * the whole thing, so the notice stays.
   *
   * Reads the MIRROR, not `getRawValue()`: that call is not a signal read, so
   * the computed would memoise on nothing and the notice would never appear.
   */
  protected readonly incompleteRange = computed(() => {
    const range = this.filterValue().range;
    return !range?.from || !range?.to;
  });

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filterValue.set(this.filters.getRawValue()));

    this.load();
  }

  /**
   * The panel's Reset — back to THIS MONTH, not to nothing.
   *
   * An empty range is not a valid state for this report: `load()` returns early
   * without both ends and the server refuses an unbounded window. A reset that
   * cleared the period would leave the screen showing its last answer with a
   * Reset that appeared to do nothing.
   */
  protected clear(): void {
    this.filters.setValue({
      range: { from: startOfMonth(), to: new Date().toISOString().slice(0, 10) },
      groupBy: 'category',
    });
    this.load();
  }

  protected load(): void {
    const { range, groupBy } = this.filters.getRawValue();
    const from = range?.from;
    const to = range?.to;
    // Refused server-side, and asking anyway would surface as a toast with no
    // explanation of which end is missing.
    if (!from || !to) return;

    this.loading.set(true);
    this.api
      .summary({ from, to, groupBy })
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

  /**
   * The width of a row's bar, as a percentage of the biggest row.
   *
   * **Multiply before dividing.** `(amount / largest) * 100` rounds every exact
   * half-way mark the wrong way in binary floating point.
   */
  protected barWidth(row: ExpenseSummaryRow): number {
    const largest = this.largest();
    if (!largest) return 0;
    return Math.round((Number(row.amount) * 100) / largest);
  }
}
