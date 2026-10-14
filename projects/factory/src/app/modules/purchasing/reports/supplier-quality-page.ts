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
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Alert,
  Badge,
  Btn,
  Datepicker,
  Kpi,
  Option,
  Select,TooltipDirective
} from '@space/ui';

import { DataTable, ListStatus, TableColumn } from '@space/ui-entity';
import { DatepickerService, provideDatepicker } from '@space/ui';

import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { REPORT_RANGES } from '../../../shared/report-ranges';
import { PrintingService } from '../../../shared/print/printing.service';
import {
  SupplierQualityPrint,
  SupplierQualityPrintRow,
} from '../../../shared/print/documents/supplier-quality-print';

import { PERM } from '../../../core/permissions/perm-keys';
import { GoodsReceiptsApi, PartnersApi } from '../data-access/purchasing.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  formatQuantity,
  PartnerLookup,
  SupplierQualityRow,
} from '../data-access/purchasing.models';


/** Every column the list can be ranked by. `name` sorts alphabetically. */
type SortKey =
  | 'name'
  | 'received'
  | 'deducted'
  | 'rejected'
  | 'rejectionRate'
  | 'accepted'
  | 'value';

/**
 * Supplier quality (`/purchasing/supplier-quality`) — what each supplier
 * actually delivered.
 *
 * ## The report that the deduction/rejection split exists to make possible
 *
 * Two columns that a lesser design would have blended into one "shortfall":
 *
 * - **Deducted** — moisture and dirt. Recovered paper arrives wet as a matter of
 *   course and the supplier is paid the dry weight. Routine, and a high figure is
 *   a pricing conversation, not a complaint.
 * - **Rejected** — the wrong grade, contamination. This is a complaint, and
 *   `rejectionRate` is the number that ranks suppliers by it.
 *
 * Blending them would make every supplier look equally bad and destroy the one
 * question this screen answers.
 *
 * ## `rejectionRate` comes from the server
 *
 * Computed there so every screen shows the same number. **Not recomputed here** —
 * two definitions of the same percentage is how two screens come to disagree
 * about which supplier is worst.
 *
 * ## Names are resolved separately
 *
 * The aggregation groups by `partnerId` and returns ids: a `$lookup` per group
 * would be a join on every request for a label that one cached lookup call
 * already has.
 */
@Component({
  selector: 'app-supplier-quality-page',
  templateUrl: './supplier-quality-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    Datepicker,
    Select,
    Option,
    Btn,
    Badge,
    Kpi,
    Alert,
    MoneyPipe,
    FilterPanel,
    DataTable,
    TooltipDirective
  ],
  providers: [
    /*
     * Both, and both are needed.
     *
     * `DatepickerService` is `providedIn: 'root'` and reads `DATEPICKER_CONFIG`
     * once, when it is constructed — so providing the config alone would be
     * read by a singleton that already exists and ignored. Providing the
     * SERVICE here gives this page's pickers their own instance, which then
     * reads the config beside it.
     *
     * Scoped to the page rather than the app for the obvious reason: an
     * attendance sheet still wants "yesterday", and a report's month-scale
     * ranges would be the wrong list everywhere else.
     */
    provideDatepicker({ ranges: REPORT_RANGES }),
    DatepickerService,
  ],
})
export class SupplierQualityPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;

  private readonly api = inject(GoodsReceiptsApi);
  private readonly partners = inject(PartnersApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  /**
   * Whether a request has ever come back.
   *
   * The table renders a different empty state for "nothing yet" than for
   * "nothing matched", so it has to be told which — and an empty first answer
   * is a real answer, not a load that has not finished.
   */
  private readonly answered = signal(false);
  /** Every group the endpoint returned. `rows` narrows it to one supplier. */
  private readonly allRows = signal<SupplierQualityRow[]>([]);
  protected readonly error = signal<string | null>(null);

  /** Names for the ids the aggregation returns. One call, not one per group. */
  private readonly names = signal<Map<string, string>>(new Map());

  protected readonly filters = this.fb.group({
    /**
     * The period, as ONE value: `{ from, to }`.
     *
     * The picker is in range mode and writes both keys together, so the two
     * can never be half-set — which is what a pair of single pickers allowed,
     * and what made "from is after to" a state the screen had to think about.
     *
     * `null` when nothing is chosen, never `{ from: '', to: '' }`: the picker
     * reads a falsy value as "no range" and would otherwise render two
     * Invalid Dates.
     */
    range: this.fb.control<{ from?: string; to?: string } | null>(null),
    /**
     * One supplier, when the question is about them.
     *
     * Filtered HERE rather than sent: the endpoint groups the whole period and
     * the rows are already in memory, so narrowing to one of them is arithmetic
     * — and the TOTALS then describe what is on screen, which is what somebody
     * comparing a supplier against the period expects.
     */
    partnerId: this.fb.control<string | null>(null),
  });

  /** Every supplier, for the picker. The same call that resolves the names. */
  protected readonly suppliers = signal<PartnerLookup[]>([]);

  /**
   * How many filters are set. Drives the panel's count and its Reset.
   *
   * A range counts as ONE, because it is one control and one decision — two
   * would make the badge read "2 filters" for a single click on "this month".
   */
  protected readonly applied = computed(() => {
    const v = this.filterValue();
    const range = v.range;
    return [range?.from || range?.to, v.partnerId].filter(Boolean).length;
  });

  /**
   * The form's value, mirrored into a signal.
   *
   * `filters.getRawValue()` is not reactive, so a `computed` reading it is
   * evaluated once and never again — the bug that shipped on the item page.
   */
  private readonly filterValue = signal(this.fb.group({}).getRawValue() as {
    range?: { from?: string; to?: string } | null;
    partnerId?: string | null;
  });

  /** The rows this screen is showing, after the supplier filter. */
  protected readonly rows = computed(() => {
    const chosen = this.filterValue().partnerId;
    const rows = this.allRows();
    return chosen ? rows.filter((r) => String(r.partnerId) === String(chosen)) : rows;
  });

  protected readonly hasRows = computed(() => this.rows().length > 0);

  // ── ordering ──────────────────────────────────────────────────────────────

  /**
   * Which column ranks the list, and which way.
   *
   * Sorted in the browser deliberately: the endpoint groups, so the whole
   * period has already arrived, and which column somebody wants to rank by is
   * a reading choice rather than a property of the data. Defaulting to the
   * rejection rate puts the conversation at the top of the screen.
   */
  protected readonly sortKey = signal<SortKey>('rejectionRate');
  protected readonly descending = signal(true);

/**
   * The table's own column definitions.
   *
   * `summable` drives the table's totals footer, which is fed from
   * `footerTotals` — so the row cannot drift out of step with the headers
   * above it, the way a hand-written `<tfoot>` eventually does.
   *
   * The rejection RATE is not summable: adding percentages gives a number that
   * means nothing. Its total is supplied as text instead.
   */
  protected readonly columns: TableColumn[] = [
    { key: 'name', labelKey: 'factory.partners.supplier', sortable: true, fixed: true },
    {
      key: 'received',
      labelKey: 'factory.supplierQuality.received',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    {
      key: 'deducted',
      labelKey: 'factory.supplierQuality.deducted',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    {
      key: 'rejected',
      labelKey: 'factory.supplierQuality.rejected',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    {
      key: 'rejectionRate',
      labelKey: 'factory.supplierQuality.rejectionRate',
      sortable: true,
      class: 'text-end',
    },
    {
      key: 'accepted',
      labelKey: 'factory.supplierQuality.accepted',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    {
      key: 'value',
      labelKey: 'factory.supplierQuality.value',
      sortable: true,
      summable: true,
      sumFormat: 'money',
      class: 'text-end',
    },
  ];

  /** What the table's own footer prints, keyed by column. */
  protected readonly footerTotals = computed(() => {
    const totals = this.totals();
    return {
      received: totals.received,
      deducted: totals.deducted,
      rejected: totals.rejected,
      accepted: totals.accepted,
      value: totals.value,
      // Text, because a summed percentage is a number that means nothing.
      rejectionRate: `${totals.rejectionRate.toFixed(2)}%`,
    } as Record<string, number | string>;
  });

  /**
   * What the table should be showing.
   *
   * The table distinguishes "nothing yet" from "nothing matched" and renders
   * different empty states, so this has to be honest about which: `idle`
   * before the first answer, `loaded` after — even when the answer was none.
   */
  protected readonly status = computed<ListStatus>(() => {
    if (this.error()) return 'error';
    if (!this.answered()) return 'loading';
    return 'loaded';
  });

  /** The table's sort indicator, in the shape it renders. */
  protected readonly sortState = computed(() => ({
    key: this.sortKey(),
    type: (this.descending() ? 'desc' : 'asc') as 'asc' | 'desc',
  }));

  protected sortBy(key: string): void {
    if (this.sortKey() === key) {
      this.descending.update((d) => !d);
      return;
    }
    this.sortKey.set(key as SortKey);
    // A name reads A→Z; every figure reads worst-or-largest first.
    this.descending.set(key !== 'name');
  }

  protected readonly sorted = computed(() => {
    const key = this.sortKey();
    const sign = this.descending() ? -1 : 1;

    return [...this.rows()].sort((a, b) => {
      if (key === 'name') {
        return sign * this.nameOf(a.partnerId).localeCompare(this.nameOf(b.partnerId));
      }
      return sign * ((a[key] ?? 0) - (b[key] ?? 0));
    });
  });

  /**
   * The bar's width, scaled to the WORST rate on screen rather than to 100%.
   *
   * A rejection rate is rarely above a few percent, so a bar drawn against 100
   * is a blank strip on every row and ranks nothing. Against the worst row the
   * bar is a comparison — which is the only thing it is for.
   */
  protected barWidth(row: SupplierQualityRow): number {
    const worst = Math.max(...this.rows().map((r) => r.rejectionRate), 0);
    if (worst <= 0) return 0;
    return Math.max(4, Math.round((row.rejectionRate / worst) * 100));
  }

  /** This supplier's share of the period's received weight. */
  protected shareOf(row: SupplierQualityRow): number {
    const total = this.allRows().reduce((sum, r) => sum + r.received, 0);
    return total > 0 ? (row.received / total) * 100 : 0;
  }

  /**
   * Clears the period and the supplier.
   *
   * `null` for the range, never an empty pair: the picker reads a falsy value
   * as "no range" and would render two Invalid Dates for `{ from: '', to: '' }`.
   */
  protected reset(): void {
    this.filters.reset({ range: null, partnerId: null });
  }

  /**
   * The totals a footer and the tiles need — summed here because the endpoint
   * groups, and summed over the FILTERED rows so they describe what is visible.
   */
  protected readonly totals = computed(() => {
    const rows = this.rows();
    const received = rows.reduce((sum, row) => sum + row.received, 0);
    const rejected = rows.reduce((sum, row) => sum + row.rejected, 0);
    return {
      received,
      receiptCount: rows.reduce((sum, row) => sum + row.receiptCount, 0),
      deducted: rows.reduce((sum, row) => sum + row.deducted, 0),
      rejected,
      accepted: rows.reduce((sum, row) => sum + row.accepted, 0),
      value: rows.reduce((sum, row) => sum + row.value, 0),
      // Guarded: a range with no receipts must read 0, not NaN.
      rejectionRate: received > 0 ? (rejected / received) * 100 : 0,
    };
  });

  constructor() {
    this.partners
      .suppliers()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows: PartnerLookup[]) => {
        this.suppliers.set(rows ?? []);
        this.names.set(new Map(rows.map((row) => [String(row._id), row.label])));
      });

    /*
     * The dates refetch; the supplier does NOT.
     *
     * Narrowing to one supplier is arithmetic on rows that have already
     * arrived, so asking the server again would be a round trip for a filter
     * the browser can apply — and the totals would then describe a different
     * set from the one on screen.
     */
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const previous = this.filterValue();
        const next = this.filters.getRawValue();
        this.filterValue.set(next);

        const moved =
          next.range?.from !== previous.range?.from ||
          next.range?.to !== previous.range?.to;

        if (moved) this.load();
      });

    this.filterValue.set(this.filters.getRawValue());

    this.load();
  }

  protected load(): void {
    const range = this.filters.getRawValue().range;
    this.loading.set(true);
    this.error.set(null);

    this.api
      .supplierQuality({
        from: range?.from || undefined,
        to: range?.to || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.allRows.set(rows ?? []);
          this.loading.set(false);
          this.answered.set(true);
        },
        error: () => {
          this.allRows.set([]);
          this.loading.set(false);
          this.answered.set(true);
          this.error.set('factory.supplierQuality.loadFailed');
        },
      });
  }

  // ── print ─────────────────────────────────────────────────────────────────

  private readonly printing = inject(PrintingService);

  /**
   * The period, as a line somebody can read off the paper.
   *
   * A printout of figures with no date range on it is a page nobody can place
   * six months later — and this report is precisely the thing taken into a
   * supplier review.
   */
  protected printedRange(): string {
    const range = this.filterValue().range;
    if (!range?.from && !range?.to) return '';
    return [range?.from || '…', range?.to || '…'].join(' → ');
  }

/**
   * Prints through the app's own letterhead, like every other document.
   *
   * The first cut printed a bare `<ng-template>` of its own markup, which came
   * out with no company header and none of the print styling — because the
   * letterhead lives in `<app-print-sheet>` and the profile behind it is
   * resolved by `PrintingService` BEFORE the job starts. A page that reaches
   * for `PrintService` directly prints before that has happened.
   *
   * The ROWS are handed over rather than re-fetched: the paper has to match
   * what was on screen, including the order it was sorted into and the supplier
   * it was narrowed to.
   *
   * The title becomes the file name under "Save as PDF", so it carries the
   * period — three exports of this report would otherwise be the same name
   * three times in one folder.
   */
  protected print(): void {
    const rows: SupplierQualityPrintRow[] = this.sorted().map((row) => ({
      partnerId: String(row.partnerId),
      // Resolved here: the aggregation returns ids, and the print component has
      // no lookup of its own to turn one into a name.
      name: this.nameOf(row.partnerId),
      receiptCount: row.receiptCount,
      received: row.received,
      deducted: row.deducted,
      rejected: row.rejected,
      accepted: row.accepted,
      rejectionRate: row.rejectionRate,
      value: row.value,
    }));

    const range = this.printedRange();
    this.printing.printReport(
      SupplierQualityPrint,
      { rows, period: range },
      range ? `supplier-quality ${range}` : 'supplier-quality',
    );
  }

  /** The supplier's name, or its id when the lookup has not resolved it. */
  protected nameOf(partnerId: string): string {
    return this.names().get(String(partnerId)) ?? String(partnerId);
  }

  /**
   * Whether a rejection rate is worth a warning tone.
   *
   * Three percent, and it is a DISPLAY threshold only — nothing in the system
   * acts on it. A real acceptance limit is a commercial term per supplier, which
   * is policy the factory states rather than a number this screen invents; this
   * is a reading aid so the eye lands on the worst rows first.
   */
  protected isPoor(row: SupplierQualityRow): boolean {
    return row.rejectionRate >= 3;
  }
}
