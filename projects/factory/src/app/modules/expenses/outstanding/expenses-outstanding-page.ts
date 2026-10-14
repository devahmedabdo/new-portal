import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Kpi } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import {
  AGE_BUCKETS,
  AgeBucket,
  bucketOf,
} from '../../receivables/data-access/receivables.models';
import { ExpensesApi } from '../data-access/expenses.api';
import {
  daysOverdue,
  ExpenseOutstandingRow,
} from '../data-access/expenses.models';

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Unpaid expenses (`/expenses/outstanding`).
 *
 * ## Why this is not the payables aging screen
 *
 * An expense recorded on credit and a supplier invoice are both debts, and they
 * clear through **different accounts**: `expensesPayableId` against
 * `accountsPayableId`. That separation is deliberate — an unpaid expense sitting
 * in accounts payable would show up in the AP balance and in **no aging list at
 * all**, because `/purchase-invoices/outstanding` reads purchase invoices and
 * nothing else.
 *
 * So this is its own list. Merging the two into one "what we owe" screen without
 * saying which document each row is would leave somebody cancelling the wrong
 * one and unable to explain the balance afterwards.
 *
 * ## Only ON CREDIT vouchers appear
 *
 * The server filters them. A `paid` voucher settled itself at the till, and
 * listing it would show the factory a debt it discharged at the gate.
 *
 * ## The buckets come from receivables, on purpose
 *
 * `bucketOf` and `AGE_BUCKETS` are imported rather than redefined: two
 * definitions of "31-60 days" in one app is a report that disagrees with the
 * one beside it, and an accounts clerk reads both screens in the same morning.
 *
 * ## Nothing here is stored
 *
 * `remainingAmount` is `total − paid` computed in the database, and `paidAmount`
 * is itself recomputed from the posted payments — so this reflects a cancelled
 * payment the moment it happens, with no figure anywhere to go stale.
 */
@Component({
  selector: 'app-expenses-outstanding-page',
  templateUrl: './expenses-outstanding-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, DecimalPipe, Badge, Kpi],
})
export class ExpensesOutstandingPage {
  protected readonly PERM = PERM;
  protected readonly buckets = AGE_BUCKETS;

  private readonly api = inject(ExpensesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly rows = signal<ExpenseOutstandingRow[]>([]);
  protected readonly loading = signal(true);

  protected readonly grandTotal = computed(() =>
    round2(
      this.rows().reduce((sum, r) => sum + Number(r.remainingAmount ?? 0), 0),
    ),
  );

  /**
   * Totals per bucket.
   *
   * Summed here rather than asked of the server, because the server returns the
   * rows anyway and a second endpoint would put the bucket boundaries in a
   * second place.
   */
  protected readonly totals = computed(() => {
    const totals: Record<AgeBucket, number> = {
      current: 0,
      '1-30': 0,
      '31-60': 0,
      '61-90': 0,
      '90+': 0,
    };
    for (const row of this.rows()) {
      const bucket = bucketOf(daysOverdue(row));
      totals[bucket] = round2(totals[bucket] + Number(row.remainingAmount ?? 0));
    }
    return totals;
  });

  /**
   * Worst first.
   *
   * An outstanding list is read to find what to pay, and the oldest debt is the
   * one that gets paid — so the sort is by how overdue, not by date, and a row
   * with no due date sorts last rather than first.
   */
  protected readonly sorted = computed(() =>
    [...this.rows()].sort((a, b) => {
      const da = daysOverdue(a) ?? Number.NEGATIVE_INFINITY;
      const db = daysOverdue(b) ?? Number.NEGATIVE_INFINITY;
      return db - da;
    }),
  );

  constructor() {
    this.api
      .outstanding()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.rows.set([]);
          this.loading.set(false);
        },
      });
  }

  protected overdue(row: ExpenseOutstandingRow): number | null {
    return daysOverdue(row);
  }

  protected bucket(row: ExpenseOutstandingRow): AgeBucket {
    return bucketOf(daysOverdue(row));
  }

  /**
   * The tone for a bucket.
   *
   * Only the two oldest are `error`: colouring everything overdue red makes a
   * screen where nothing stands out, and a bill three days past its date is
   * ordinary in this trade.
   */
  protected toneOf(
    bucket: AgeBucket,
  ): 'success' | 'warning' | 'error' | 'neutral' {
    if (bucket === 'current') return 'success';
    if (bucket === '1-30') return 'neutral';
    if (bucket === '31-60') return 'warning';
    return 'error';
  }

  /** The payee. Always a partner here — a credit voucher requires one. */
  protected nameOf(row: ExpenseOutstandingRow): string {
    return row.partner?.name ?? '—';
  }

  /** The number the other party recognises, with our code as the fallback. */
  protected refOf(row: ExpenseOutstandingRow): string {
    return row.documentNo || row.code;
  }
}
