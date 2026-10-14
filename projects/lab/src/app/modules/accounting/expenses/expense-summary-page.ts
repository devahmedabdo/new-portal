import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Card, Datepicker, Kpi, Loading, Option, Select, TooltipDirective } from '@space/ui';

import { MoneyPipe } from '../../../shared/money/money.pipe';
import { ExpensesApi } from '../data-access/accounting.api';
import { ExpenseGrouping, ExpenseSummary, localDay, monthStart } from '../data-access/accounting.models';

/** The period a report opens on, and resets to: this month so far. */
function thisMonth(): { from: string; to: string } {
  const today = localDay();
  return { from: monthStart(today), to: today };
}

const GROUPINGS: ExpenseGrouping[] = ['category', 'method'];

/** One row of the report, with its share of the period worked out. */
export interface SummaryLine {
  key: string | null;
  label: string | null;
  total: number;
  count: number;
  /** Whole percent of the period's total; null when the period spent nothing. */
  share: number | null;
}

/**
 * What the laboratory spent, and on what (`/expenses/summary`).
 *
 * One endpoint, two groupings — by category or by how it was paid — so one
 * screen with a selector rather than two reports that could drift apart.
 *
 * **Both ends of the period are required**, and the server insists: an open
 * `from` would scan every expense ever recorded, and a `to` of "now" answers
 * differently every time the same report is run. The period is one range
 * control, so it cannot be half-cleared, and Reset goes back to this month.
 *
 * The total is the server's, never a sum of the rows here. Each row's bar is its
 * SHARE of that total — the bar and the percentage beside it always agree — in
 * one hue on a lighter track of the same ramp; the figures stay in text columns
 * so nothing is read from colour alone.
 */
@Component({
  selector: 'app-expense-summary-page',
  templateUrl: './expense-summary-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    DatePipe,
    MoneyPipe,
    Card,
    Datepicker,
    Select,
    Option,
    Btn,
    Kpi,
    Alert,
    Loading,
    TooltipDirective,
  ],
  providers: [
  ],
})
export class ExpenseSummaryPage {
  protected readonly groupings = GROUPINGS;

  private readonly api = inject(ExpensesApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  /** Seeded in the shape the range picker emits: `{ from, to }` as `yyyy-MM-dd`. */
  protected readonly filters = this.fb.group({
    range: this.fb.control<{ from?: string; to?: string } | null>(thisMonth()),
    groupBy: this.fb.control<ExpenseGrouping>('category'),
  });

  protected readonly report = signal<ExpenseSummary | null>(null);
  /** The period and grouping the report on screen was asked for. */
  protected readonly applied = signal<{ from: string; to: string; groupBy: ExpenseGrouping } | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  /** A period with an end missing — the server would refuse it, so it is never sent. */
  protected readonly incomplete = signal(false);

  protected readonly lines = computed<SummaryLine[]>(() => {
    const report = this.report();
    if (!report) return [];
    return report.groups.map((group) => ({
      key: group.key,
      label: group.name ?? null,
      total: group.total,
      count: group.count,
      // Multiply before dividing: (x / total) * 100 rounds exact halves the wrong way.
      share: report.total > 0 ? Math.round((group.total * 100) / report.total) : null,
    }));
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    const { range, groupBy } = this.filters.getRawValue();
    if (!range?.from || !range?.to) {
      this.incomplete.set(true);
      return;
    }
    this.incomplete.set(false);
    this.loading.set(true);
    this.failed.set(false);

    const asked = { from: range.from, to: range.to, groupBy };
    this.api
      .summary(asked.from, asked.to, asked.groupBy)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => {
          this.report.set(report);
          this.applied.set(asked);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  /** Back to this month by category — an empty period is not a state this report has. */
  protected reset(): void {
    this.filters.setValue({ range: thisMonth(), groupBy: 'category' });
    this.load();
  }

  /** The row's name: its category, its method, or "no category" for an unnamed group. */
  protected lineLabelKey(line: SummaryLine, groupBy: ExpenseGrouping): string | null {
    if (groupBy === 'method') return line.key ? `lis.paymentMethod.${line.key}` : null;
    return null;
  }
}
