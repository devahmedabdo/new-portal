import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { forkJoin } from 'rxjs';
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
  Table,
  TooltipDirective,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { ItemsApi } from '../../inventory/data-access/inventory.api';
import {
  formatQuantity,
} from '../../manufacturing/data-access/manufacturing.models';
import { CostSheetsApi } from '../data-access/costing.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  CostPerUnitRow,
  VarianceRow,
  varianceTone,
} from '../data-access/costing.models';

/**
 * The two questions a costing report is opened to answer.
 *
 * ## "What does a tonne cost?" — weighted, never averaged
 *
 * The server divides summed cost by summed output. Two batches of ten and a
 * thousand tonnes do not contribute equally, and averaging the per-unit figures
 * is the commonest way a costing report lies. **Any secondary figure this screen
 * computes must be weighted the same way** — which is why the totals strip here
 * sums the money and the output separately rather than averaging the column.
 *
 * ## "Where did the overrun come from?" — in the component types
 *
 * "Planned 15,000 against actual 15,850, and the 850 came from energy." The
 * buckets are the answer's vocabulary, which is what `CostComponentType` exists
 * for rather than a free-text label.
 *
 * ## Approved sheets only
 *
 * A draft is arithmetic somebody is still re-running — `process` replaces its
 * lines wholesale — and a report that averaged half-finished sheets would move
 * every time somebody pressed a button. The server filters; the screen says so.
 *
 * ## The product column names the PRODUCT
 *
 * `CostPerUnitRow` carries `productId` and no name, and this screen used to
 * render the raw ObjectId at the user — twenty-four hex characters in the column
 * somebody reads the report by. The labels are resolved per DISTINCT id rather
 * than through the lookup cache, which is capped at 50 rows server-side and
 * would silently stop naming products on a wide report.
 */
@Component({
  selector: 'app-cost-reports-page',
  templateUrl: './cost-reports-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    Card,
    Kpi,
    Table,
    Column,
    Datepicker,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Loading,
    TooltipDirective,
    MoneyPipe,
  ],
})
export class CostReportsPage {
  protected readonly quantity = formatQuantity;
  protected readonly varianceTone = varianceTone;

  private readonly api = inject(CostSheetsApi);
  private readonly items = inject(ItemsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly productId = signal<string>('');

  protected readonly perUnit = signal<CostPerUnitRow[]>([]);
  protected readonly variance = signal<VarianceRow[]>([]);
  protected readonly loading = signal(false);

  /** Product code by id, so the table names what it is reporting on. */
  private readonly labels = signal<Record<string, string>>({});

  /**
   * The totals, summed rather than averaged.
   *
   * Dividing the summed cost by the summed output is the same weighting the
   * server does per product. Averaging the `costPerUnit` column would reproduce
   * exactly the lie the server's aggregation was written to avoid.
   */
  protected readonly totals = computed(() => {
    const rows = this.perUnit();
    const produced = rows.reduce((sum, row) => sum + (Number(row.produced) || 0), 0);
    const actual = rows.reduce((sum, row) => sum + (Number(row.actual) || 0), 0);
    const planned = rows.reduce((sum, row) => sum + (Number(row.planned) || 0), 0);
    const netWaste = rows.reduce((sum, row) => sum + (Number(row.netWaste) || 0), 0);

    return {
      sheets: rows.reduce((sum, row) => sum + (Number(row.sheets) || 0), 0),
      produced,
      actual,
      planned,
      netWaste,
      variance: Math.round((actual - planned) * 100) / 100,
      costPerUnit: produced > 0 ? Math.round((actual / produced) * 100) / 100 : 0,
    };
  });

  /** The bucket carrying the largest overrun — what the eye should go to. */
  protected readonly worstBucket = computed(() => {
    const rows = [...this.variance()].sort(
      (a, b) => (Number(b.variance) || 0) - (Number(a.variance) || 0),
    );
    const worst = rows[0];
    return worst && Number(worst.variance) > 0 ? worst : null;
  });

  protected readonly hasRows = computed(() => this.perUnit().length > 0);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);

    const range = {
      from: this.from() || undefined,
      to: this.to() || undefined,
    };

    this.api
      .costPerUnit({ ...range, productId: this.productId() || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        this.perUnit.set(rows ?? []);
        this.loading.set(false);
        this.resolveLabels(rows ?? []);
      });

    this.api
      .variance(range)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.variance.set(rows ?? []));
  }

  /** One request per DISTINCT product, not per row. */
  private resolveLabels(rows: CostPerUnitRow[]): void {
    const ids = [...new Set(rows.map((row) => String(row.productId)))].filter(
      Boolean,
    );
    if (!ids.length) {
      this.labels.set({});
      return;
    }

    forkJoin(ids.map((id) => this.items.get(id)))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          const map: Record<string, string> = {};
          for (const item of items) map[String(item._id)] = item.code ?? '';
          this.labels.set(map);
        },
        // A name that will not resolve is a dash, not a broken report.
        error: () => this.labels.set({}),
      });
  }

  protected label(id: ObjectId | null | undefined): string {
    if (!id) return '—';
    return this.labels()[String(id)] || '—';
  }

  protected onProduct(value: unknown): void {
    this.productId.set(value ? String(value) : '');
    this.load();
  }

  /** What share of the total actual one bucket carries. */
  protected share(row: VarianceRow): number {
    const total = this.variance().reduce(
      (sum, entry) => sum + (Number(entry.actual) || 0),
      0,
    );
    if (!total) return 0;
    // Multiply before dividing: `(x / total) * 100` rounds every exact
    // half-way mark the wrong way in binary floating point.
    return Math.round(((Number(row.actual) || 0) * 100 * 10) / total) / 10;
  }
}
