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
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import {
  Alert,
  Btn,
  Datepicker,
  Kpi,
  Loading,
} from '@space/ui';

import { AccountingReportsApi } from '../data-access/accounting.api';
import { BalanceSheet, TrialBalanceRow } from '../data-access/accounting.models';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The balance sheet (`/accounting/reports/balance-sheet`).
 *
 * ## A point in time, not a range
 *
 * A balance sheet is a snapshot: it sums everything posted up to `asAt`. That is
 * why this screen has one date control where the income statement has two.
 *
 * ## The period's profit is a line of its own
 *
 * There is no year-end closing entry in this phase, so retained earnings does not
 * yet hold the profit — and the sheet would not balance without it. The three
 * equity figures are therefore shown separately: what was contributed, what the
 * period earned, and the sum. That is the honest reading, and it is what the
 * accounting equation actually says.
 *
 * ## `difference` is shown, not thrown
 *
 * Zero on healthy books. Anything else is a red line above the tables, with
 * every row still rendered — hiding it behind an error page would remove the one
 * thing worth seeing.
 */
@Component({
  selector: 'app-balance-sheet-page',
  templateUrl: './balance-sheet-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    LocalizedPipe,
    Datepicker,
    Btn,
    Kpi,
    Alert,
    Loading,
  ],
})
export class BalanceSheetPage {
  protected readonly sheet = signal<BalanceSheet | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(AccountingReportsApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filters = inject(NonNullableFormBuilder).group({
    asAt: todayIso(),
  });

  protected readonly unbalanced = computed(
    () => (this.sheet()?.difference ?? 0) !== 0,
  );

  /** What funds the assets: liabilities plus equity. */
  protected readonly funding = computed(() => {
    const sheet = this.sheet();
    if (!sheet) return 0;
    return sheet.liabilities.total + sheet.equity.total;
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    const { asAt } = this.filters.getRawValue();
    this.loading.set(true);

    this.api
      .balanceSheet(asAt || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (sheet) => {
          this.sheet.set(sheet);
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  /** The rows behind one figure. The range ends at `asAt` — it is cumulative. */
  protected openLedger(row: TrialBalanceRow): void {
    const { asAt } = this.filters.getRawValue();
    void this.router.navigate(['/accounting/reports/ledger', row.accountId], {
      queryParams: asAt ? { to: asAt } : {},
    });
  }
}
