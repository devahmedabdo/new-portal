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
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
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
import { AccountingReportsApi } from '../data-access/accounting.api';
import { IncomeStatement, TrialBalanceRow } from '../data-access/accounting.models';
import { Chart } from '../../../shared/chart/chart';
import { ChartData } from '../../../shared/chart/chart.models';

/** The first day of the current month, as `YYYY-MM-DD`. */
function monthStart(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The income statement (`/accounting/reports/income-statement`).
 *
 * ## It defaults to a range, unlike the trial balance
 *
 * An income statement measures a **stretch of time** — "what did we earn" is
 * meaningless without one — so this opens on the current month rather than on
 * everything ever posted. The trial balance is the opposite case and defaults to
 * cumulative.
 *
 * ## Leaf rows only, and that is the server's choice
 *
 * The endpoint returns leaf accounts, not group headings, because a statement
 * that listed both would show every figure twice. The chart ranks the largest
 * expense accounts, which is the question this screen is usually opened for:
 * where did the money go.
 */
@Component({
  selector: 'app-income-statement-page',
  templateUrl: './income-statement-page.html',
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
    Kpi,
    Alert,
    Loading,
    Chart,
  ],
})
export class IncomeStatementPage {

  protected readonly report = signal<IncomeStatement | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(AccountingReportsApi);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly fb = inject(NonNullableFormBuilder);

  /** The current month — an income statement is always of a period. */
  protected readonly filters = this.fb.group({
    /**
     * The period, as ONE value: `{ from, to }`.
     *
     * The picker is in range mode and writes both keys together, so the two can
     * never be half-set — which is what a pair of single pickers allowed, and
     * what made "from is after to" a state the screen had to think about.
     *
     * Seeded with the current month rather than left null, because an income
     * statement is always OF a period: an empty one would report every entry
     * ever posted, which is a figure nobody asked for.
     */
    range: this.fb.control<{ from?: string; to?: string } | null>({
      from: monthStart(),
      to: todayIso(),
    }),
    /**
     * Empty means EVERY entry, not "the sum of the departments".
     *
     * Unfiltered includes the entries that carry no department at all — sales,
     * purchases, treasury — so the departments never add up to the total, and
     * the screen says so instead of leaving somebody to find the gap.
     */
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
    const v = this.filterValue();
    return [v.range?.from || v.range?.to, v.departmentId].filter(Boolean).length;
  });

  /**
   * The largest expense accounts, ranked. Where the money went.
   *
   * Sorted here and **not** truncated: `<app-chart>` folds the tail into one
   * "other" bar, so the chart still totals what the table below it reports.
   * The `.slice(0, 10)` this replaced dropped the remainder silently, and the
   * two figures disagreed by however much the eleventh account onwards spent.
   *
   * `null` rather than an empty shape when there is nothing: that is what the
   * component reads as "say so", and an income statement with no expenses at
   * all is a real state on a fresh set of books.
   */
  protected readonly chart = computed<ChartData | null>(() => {
    const rows = [...(this.report()?.expenses.rows ?? [])]
      .filter((row) => row.balance > 0)
      .sort((a, b) => b.balance - a.balance);

    if (!rows.length) return null;

    return {
      categories: rows.map((row) => this.labelOf(row)),
      series: [
        {
          name: this.transloco.translate('factory.accountType.expense'),
          data: rows.map((row) => row.balance),
        },
      ],
    };
  });

  protected readonly margin = computed(() => {
    const report = this.report();
    if (!report || !report.revenue.total) return null;
    return (report.netProfit / report.revenue.total) * 100;
  });

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filterValue.set(this.filters.getRawValue()));

    this.load();
  }

  /** The panel's Reset. Back to the current month, not to nothing. */
  protected clear(): void {
    this.filters.setValue({
      range: { from: monthStart(), to: todayIso() },
      departmentId: '',
    });
    this.load();
  }

  protected load(): void {
    const { range, departmentId } = this.filters.getRawValue();
    const from = range?.from;
    const to = range?.to;
    this.loading.set(true);

    this.api
      .incomeStatement({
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

  /** Jump to the account's own statement — the rows behind one figure. */
  protected openLedger(row: TrialBalanceRow): void {
    const { range } = this.filters.getRawValue();
    const from = range?.from;
    const to = range?.to;
    void this.router.navigate(['/accounting/reports/ledger', row.accountId], {
      queryParams: {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      },
    });
  }

  private labelOf(row: TrialBalanceRow): string {
    return `${row.code} ${localize(row.name, this.lang.lang())}`;
  }
}
