import { DatePipe } from '@angular/common';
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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Badge, Btn, Datepicker, Loading, Option, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { StockReportsApi } from '../data-access/stock.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  formatQuantity,
  ItemLedgerResult,
  movementTone,
  StockLedgerRow,
} from '../data-access/stock.models';

/**
 * One item's ledger (`/inventory/stock/ledger/:itemId`) — every movement that
 * touched it, with a running balance.
 *
 * ## Route params come from `ActivatedRoute`, not `input()`
 *
 * `provideRouter(routes)` in `app.config.ts` has no `withComponentInputBinding()`,
 * so a screen opened by URL must read `ActivatedRoute`. Declaring the param as
 * `input.required` compiles, renders nothing, and throws NG0950 with no request
 * and no error banner — a blank page, which is the hardest failure to diagnose
 * from a screenshot. And the observables rather than `snapshot`, because this
 * screen navigates to itself: changing the warehouse rewrites the query string,
 * and the router reuses the component.
 *
 * ## The opening balance is a row, not a footnote
 *
 * `openingBalance` is the figure BEFORE the window, and it is why the first
 * movement's balance is not simply its own quantity. A ledger that starts at zero
 * mid-year reads as though the factory had nothing, and every row after it is
 * wrong. So it is rendered as a labelled first row.
 *
 * ## A draft is shown and does not count
 *
 * `countsInBalance` is false for a draft: its row repeats the previous balance
 * and is styled distinctly. Rendering a draft as though it counted is how stock
 * appears on a screen before it exists in the ledger.
 */
@Component({
  selector: 'app-item-ledger-page',
  templateUrl: './item-ledger-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    LocalizedPipe,
    Select,
    Option,
    Datepicker,
    Btn,
    Badge,
    Alert,
    Loading,
    MoneyPipe,
  ],
})
export class ItemLedgerPage {
  protected readonly quantity = formatQuantity;
  protected readonly tone = movementTone;

  private readonly reports = inject(StockReportsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  protected readonly result = signal<ItemLedgerResult | null>(null);
  protected readonly error = signal<string | null>(null);

  private readonly itemId = signal<ObjectId | null>(null);

  protected readonly filters = this.fb.group({
    warehouseId: this.fb.control<string | null>(null),
    from: this.fb.control(''),
    to: this.fb.control(''),
    includeDrafts: this.fb.control(false),
  });

  protected readonly rows = computed<StockLedgerRow[]>(
    () => this.result()?.rows ?? [],
  );

  protected readonly hasRows = computed(() => this.rows().length > 0);

  /**
   * Does the closing balance agree with the last row?
   *
   * It always should — the server computes both from the same pipeline — so this
   * is a self-check rather than a feature. Shown when it fails, because a
   * disagreement means the running total and the aggregation have diverged, and
   * that is worth seeing rather than smoothing over.
   */
  protected readonly balanceAgrees = computed(() => {
    const result = this.result();
    if (!result || !result.rows?.length) return true;
    const last = result.rows[result.rows.length - 1];
    return Math.abs(last.balance - result.closingBalance) < 0.001;
  });

  constructor() {
    // Params AND query params, together: the item comes from the path and the
    // warehouse from the query, and both can change without the component being
    // recreated.
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([params, query]) => {
        this.itemId.set(params.get('itemId'));
        const warehouseId = query.get('warehouseId');
        if (warehouseId !== this.filters.controls.warehouseId.value) {
          this.filters.controls.warehouseId.setValue(warehouseId, {
            emitEvent: false,
          });
        }
        this.load();
      });

    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());
  }

  protected load(): void {
    const itemId = this.itemId();
    if (!itemId) return;

    const v = this.filters.getRawValue();
    this.loading.set(true);
    this.error.set(null);

    this.reports
      .ledger({
        itemId,
        warehouseId: v.warehouseId || undefined,
        from: v.from || undefined,
        to: v.to || undefined,
        includeDrafts: v.includeDrafts || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.result.set(result);
          this.loading.set(false);
        },
        error: () => {
          this.result.set(null);
          this.loading.set(false);
          this.error.set('factory.itemLedger.loadFailed');
        },
      });
  }

  /** Opens the movement a row came from. */
  protected openMovement(row: StockLedgerRow): void {
    void this.router.navigate(['/inventory/stock-movements'], {
      queryParams: { movement: row.movementId },
    });
  }
}
