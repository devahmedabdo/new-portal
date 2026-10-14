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
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Column,
  Datepicker,
  Kpi,
  Loading,
  Option,
  Select,
  Selection,
  Table,
} from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { ItemsApi } from '../data-access/inventory.api';
import { StockReportsApi } from '../data-access/stock.api';
import { formatQuantity, StockOnHandRow } from '../data-access/stock.models';
import { MoneyPipe } from '../../../shared/money.pipe';

/** What every control reads before anybody touches it — the baseline `applied` counts against. */
const DEFAULTS = {
  warehouseId: null as string | null,
  itemType: null as string | null,
  categoryId: null as string | null,
  asOf: '',
  byWarehouse: false,
  includeZero: false,
  belowReorderOnly: false,
};

/**
 * Stock on hand (`/inventory/stock/on-hand`) — what the factory holds and what
 * it is worth.
 *
 * ## `asOf` is a first-class control, not a special report
 *
 * Nothing on the server stores a balance: every figure is an aggregation over
 * the movements. So a valuation at last month's close costs exactly what today's
 * costs, and the date belongs in the filter panel rather than behind a separate
 * "historical stock" screen.
 *
 * ## Nothing is cached, deliberately
 *
 * Not here and not on the server. A cached stock balance is the stored balance
 * this whole design refuses, moved one layer out and given a TTL — wrong for a
 * bounded but unpredictable window, and nobody can tell by looking. The RBAC
 * cache already taught that lesson: it was slow in the dangerous direction for
 * an hour at a time. Every control change refetches, and the panel carries an
 * explicit refresh for the case where nothing changed but the stock did.
 *
 * ## `byWarehouse` changes the question, not just the grouping
 *
 * Off, a row is an item and its total — what a purchasing decision wants. On, a
 * row is an item in one hall — what a stock count wants. The per-warehouse rows
 * for an item sum to its single-row total, which is a useful thing to be able to
 * check on screen.
 *
 * ## `includeZero` stays off by default
 *
 * An item that has never moved is exactly what somebody auditing a newly-keyed
 * catalogue is looking for, and exactly the 960 empty rows nobody else wants in
 * front of the 40 that matter.
 */
@Component({
  selector: 'app-stock-on-hand-page',
  templateUrl: './stock-on-hand-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    FilterPanel,
    Card,
    Kpi,
    Table,
    Column,
    Select,
    Option,
    Selection,
    Datepicker,
    Badge,
    Btn,
    Alert,
    Loading,
    MoneyPipe,
  ],
})
export class StockOnHandPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;

  private readonly reports = inject(StockReportsApi);
  private readonly items = inject(ItemsApi);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  protected readonly rows = signal<StockOnHandRow[]>([]);
  protected readonly totalValue = signal(0);
  protected readonly error = signal<string | null>(null);

  /** The item types, so the filter cannot drift from the server's own list. */
  protected readonly itemTypes = signal<string[]>([]);

  protected readonly filters = this.fb.group({
    warehouseId: this.fb.control<string | null>(DEFAULTS.warehouseId),
    itemType: this.fb.control<string | null>(DEFAULTS.itemType),
    categoryId: this.fb.control<string | null>(DEFAULTS.categoryId),
    asOf: this.fb.control(DEFAULTS.asOf),
    byWarehouse: this.fb.control(DEFAULTS.byWarehouse),
    includeZero: this.fb.control(DEFAULTS.includeZero),
    belowReorderOnly: this.fb.control(DEFAULTS.belowReorderOnly),
  });

  /**
   * How many controls are set to something other than their default.
   *
   * Drives the panel's count and its Reset button, which is what lets an empty
   * result say whether that is the data or the filters. Mirrored into a signal
   * because a `FormGroup` is not one — nothing recomputes a `computed` that
   * reads `filters.value` directly.
   */
  private readonly formValue = signal(this.filters.getRawValue());

  protected readonly applied = computed(() => {
    const value = this.formValue() as Record<string, unknown>;
    return Object.entries(DEFAULTS).filter(
      ([key, fallback]) => (value[key] ?? null) !== (fallback ?? null),
    ).length;
  });

  /** How many rows are under their reorder level — the number a KPI tile wants. */
  protected readonly belowReorderCount = computed(
    () => this.rows().filter((row) => row.belowReorder).length,
  );

  protected readonly hasRows = computed(() => this.rows().length > 0);

  /** `byWarehouse` adds a column, so the table has to know. */
  protected readonly splitByWarehouse = computed(
    () => !!(this.formValue() as { byWarehouse?: boolean }).byWarehouse,
  );

  /**
   * The red tint on a row under its reorder level.
   *
   * A tone rather than a column: it reads faster than a boolean, and the
   * reorder level itself is only interesting once it has been crossed.
   */
  protected readonly rowClass = (row: StockOnHandRow): string =>
    row.belowReorder ? 'bg-error-soft' : '';

  constructor() {
    this.items
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.itemTypes.set(enums.types ?? []));

    // Every control change refetches. See the caching note on the class.
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.formValue.set(this.filters.getRawValue());
        this.load();
      });

    this.load();
  }

  protected load(): void {
    const v = this.filters.getRawValue();
    this.loading.set(true);
    this.error.set(null);

    this.reports
      .onHand({
        warehouseId: v.warehouseId || undefined,
        itemType: v.itemType || undefined,
        categoryId: v.categoryId || undefined,
        asOf: v.asOf || undefined,
        byWarehouse: v.byWarehouse || undefined,
        includeZero: v.includeZero || undefined,
        belowReorderOnly: v.belowReorderOnly || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.rows.set(result.rows ?? []);
          this.totalValue.set(result.totalValue ?? 0);
          this.loading.set(false);
        },
        error: () => {
          // The screen keeps its shape: an error banner above an empty table
          // rather than a blank page, so the controls are still usable.
          this.rows.set([]);
          this.totalValue.set(0);
          this.loading.set(false);
          this.error.set('factory.stockOnHand.loadFailed');
        },
      });
  }

  /**
   * Back to the defaults, in ONE emission.
   *
   * `reset()` on the group rather than seven `setValue` calls: each of those
   * would fire `valueChanges` and start a request, so a reset would run the
   * report seven times and race its own answers.
   */
  protected reset(): void {
    this.filters.reset(DEFAULTS);
  }

  /**
   * The natural next question from any row: this item holds 124 tons — from what?
   *
   * Carries the warehouse through when the view is split by warehouse, so the
   * ledger opens on the same slice the row represented.
   */
  protected openLedger(row: StockOnHandRow): void {
    void this.router.navigate(['/inventory/stock/ledger', row.itemId], {
      queryParams: {
        warehouseId: row.warehouseId ?? undefined,
      },
    });
  }
}
