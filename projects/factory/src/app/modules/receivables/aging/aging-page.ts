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
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Badge, Btn, Card, Kpi, TooltipDirective } from '@space/ui';
import { DataTable, ListStatus, TableColumn } from '@space/ui-entity';
import { ExportFormat, ExportRenderer } from '@space/core-export';

import { PERM } from '../../../core/permissions/perm-keys';
import { PrintingService } from '../../../shared/print/printing.service';
import {
  AgingPrint,
  AgingPrintRow,
} from '../../../shared/print/documents/aging-print';
import {
  PurchaseInvoicesApi,
  SalesInvoicesApi,
} from '../data-access/receivables.api';
import {
  AGE_BUCKETS,
  AgeBucket,
  agingTotals,
  bucketOf,
  daysOverdue,
  OutstandingRow,
} from '../data-access/receivables.models';

/** Every column the list can be ranked by. */
type SortKey =
  | 'reference'
  | 'partner'
  | 'invoiceDate'
  | 'dueDate'
  | 'totalAmount'
  | 'paidAmount'
  | 'remainingAmount'
  | 'age';

const isoDate = (value: unknown): string =>
  value ? String(value).slice(0, 10) : '';

/**
 * Aging — who owes the factory, or whom the factory owes.
 *
 * ## One screen, both directions, decided by the route
 *
 * `/receivables/receivables-aging` and `/receivables/payables-aging` render the
 * same component with a different `data.agingDirection`. The two questions have
 * identical shape — an outstanding balance, a due date, a bucket — and two
 * components would be the same table twice, drifting until one grew a column
 * the other lacked for no reason anybody remembered.
 *
 * ## The buckets are computed here, and only here
 *
 * The server returns the outstanding rows; the boundaries of "31-60 days" live
 * in `receivables.models`. Asking the server for the totals as well would put
 * the boundaries in two places, and two definitions of a bucket is a summary
 * that disagrees with the list printed beneath it.
 *
 * ## The app's own table, driven by INPUTS rather than `provideDataTable`
 *
 * `/outstanding` returns one flat array with no pagination, so a store would be
 * wrapping it in a page envelope it does not have — and `items`/`status`
 * override the store precisely for this case. Sorting is therefore this page's:
 * the rows are already in memory, and which column ranks the list is a reading
 * choice rather than a property of the data.
 *
 * ## Nothing here is stored
 *
 * `remainingAmount` is `total − paid` computed in the database, and `paidAmount`
 * is itself recomputed from the posted payments. So this screen reflects a
 * cancelled payment the moment it happens, with no figure anywhere to go stale
 * — the same reason no account in this ERP stores a balance.
 */
@Component({
  selector: 'app-aging-page',
  templateUrl: './aging-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    DecimalPipe,
    Badge,
    Btn,
    Card,
    Kpi,
    TooltipDirective,
    DataTable,
  ],
})
export class AgingPage {
  protected readonly PERM = PERM;
  protected readonly buckets = AGE_BUCKETS;

  private readonly route = inject(ActivatedRoute);
  private readonly purchaseApi = inject(PurchaseInvoicesApi);
  private readonly salesApi = inject(SalesInvoicesApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);
  private readonly exporter = inject(ExportRenderer);
  private readonly transloco = inject(TranslocoService);

  protected readonly rows = signal<OutstandingRow[]>([]);
  protected readonly loading = signal(true);
  /** False until the first answer, so "nothing yet" is not read as "none". */
  private readonly answered = signal(false);
  protected readonly exporting = signal(false);

  /** `payables` or `receivables`, from the route's own data. */
  protected readonly direction = signal<'payables' | 'receivables'>(
    'receivables',
  );

  protected readonly totals = computed(() => agingTotals(this.rows()));

  protected readonly grandTotal = computed(
    () =>
      Math.round(
        this.rows().reduce((sum, r) => sum + Number(r.remainingAmount ?? 0), 0) *
          100,
      ) / 100,
  );

  /**
   * One view-model per row, derived once per fetch or re-sort.
   *
   * The bucket, the days late, the party's name and the reference were all
   * METHOD calls in the template — and a method in a template runs on every
   * change-detection pass, for every row, whatever caused the pass. `bucket()`
   * and `overdue()` were each called twice per row on top of that.
   */
  protected readonly vms = computed(() =>
    this.rows().map((row) => {
      const late = daysOverdue(row);
      return {
        row,
        id: String(row._id),
        reference: row.supplierInvoiceNo || row.code,
        partner:
          (row as unknown as { partner?: { name?: string } }).partner?.name ??
          '',
        invoiceDate: isoDate(row.invoiceDate),
        dueDate: isoDate(row.dueDate),
        totalAmount: Number(row.totalAmount ?? 0),
        paidAmount: Number(row.paidAmount ?? 0),
        remainingAmount: Number(row.remainingAmount ?? 0),
        bucket: bucketOf(late),
        daysLate: late,
      };
    }),
  );

  /**
   * The rows in reading order — worst first by default.
   *
   * An aging screen is read to find who to chase, and the oldest debt is the
   * one that gets chased. A row with no due date sorts last rather than first:
   * no terms agreed is not the same as nothing owed for a very long time.
   */
  protected readonly sorted = computed(() => {
    const key = this.sortKey();
    const sign = this.descending() ? -1 : 1;

    return [...this.vms()].sort((a, b) => {
      if (key === 'age') {
        const da = a.daysLate ?? Number.NEGATIVE_INFINITY;
        const db = b.daysLate ?? Number.NEGATIVE_INFINITY;
        return (da - db) * sign;
      }
      const av = a[key];
      const bv = b[key];
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * sign;
      }
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * sign;
    });
  });

  protected readonly hasRows = computed(() => this.sorted().length > 0);

  /**
   * The table's own column definitions.
   *
   * `summable` drives the table's totals footer, which is fed from
   * `footerTotals` — so the row cannot drift out of step with the headers above
   * it, the way a hand-written `<tfoot>` eventually does.
   *
   * The age column is not summable: adding buckets gives nothing.
   */
  protected readonly columns: TableColumn[] = [
    {
      key: 'reference',
      labelKey: 'factory.aging.fields.reference',
      sortable: true,
      fixed: true,
    },
    { key: 'partner', labelKey: 'factory.aging.fields.partner', sortable: true },
    {
      key: 'invoiceDate',
      labelKey: 'factory.aging.fields.invoiceDate',
      sortable: true,
    },
    {
      key: 'dueDate',
      labelKey: 'factory.aging.fields.dueDate',
      sortable: true,
    },
    {
      key: 'totalAmount',
      labelKey: 'factory.aging.fields.total',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    {
      key: 'paidAmount',
      labelKey: 'factory.aging.fields.paid',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    {
      key: 'remainingAmount',
      labelKey: 'factory.aging.fields.remaining',
      sortable: true,
      summable: true,
      class: 'text-end',
    },
    { key: 'age', labelKey: 'factory.aging.fields.age', sortable: true },
  ];

  /** What the table's own footer prints, keyed by column. */
  protected readonly footerTotals = computed(() => {
    const rows = this.vms();
    const sum = (pick: (vm: (typeof rows)[number]) => number) =>
      Math.round(rows.reduce((acc, vm) => acc + pick(vm), 0) * 100) / 100;

    return {
      totalAmount: sum((vm) => vm.totalAmount),
      paidAmount: sum((vm) => vm.paidAmount),
      remainingAmount: sum((vm) => vm.remainingAmount),
    } as Record<string, number | string>;
  });

  /**
   * What the table should be showing.
   *
   * The table distinguishes "nothing yet" from "nothing matched" and renders
   * different empty states, so this has to be honest about which.
   */
  protected readonly status = computed<ListStatus>(() =>
    this.answered() ? 'loaded' : 'loading',
  );

  private readonly sortKey = signal<SortKey>('age');
  private readonly descending = signal(true);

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
    // A fresh column starts worst-first for the same reason the default does.
    this.descending.set(true);
  }

  /** The screen's own title, which is also the printed one. */
  protected readonly title = computed(() =>
    this.transloco.translate(
      this.direction() === 'payables'
        ? 'factory.aging.payablesTitle'
        : 'factory.aging.receivablesTitle',
    ),
  );

  protected readonly description = computed(() =>
    this.transloco.translate(
      this.direction() === 'payables'
        ? 'factory.aging.payablesDescription'
        : 'factory.aging.receivablesDescription',
    ),
  );

  constructor() {
    this.route.data
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data) => {
        const dir =
          (data['agingDirection'] as 'payables' | 'receivables') ??
          'receivables';
        this.direction.set(dir);
        this.load(dir);
      });
  }

  protected load(direction = this.direction()): void {
    this.loading.set(true);
    const api = direction === 'payables' ? this.purchaseApi : this.salesApi;
    api
      .outstanding()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows ?? []);
          this.loading.set(false);
          this.answered.set(true);
        },
        error: () => {
          this.rows.set([]);
          this.loading.set(false);
          this.answered.set(true);
        },
      });
  }

  /**
   * The tone for a bucket.
   *
   * Only the two oldest are `error`: colouring everything overdue red makes a
   * screen where nothing stands out, and a debt three days past its date is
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

  /**
   * Print what is on screen, in the order it is on screen.
   *
   * Through `PrintingService` and not `PrintService`: the report has to wait for
   * the company profile, or the letterhead comes out blank. `printComponent`
   * renders and calls `window.print()` on the next frame, synchronously, so
   * anything still in flight never reaches the paper.
   */
  protected print(): void {
    const rows: AgingPrintRow[] = this.sorted().map((vm) => ({
      id: vm.id,
      reference: vm.reference,
      partner: vm.partner || '—',
      invoiceDate: vm.invoiceDate,
      dueDate: vm.dueDate,
      totalAmount: vm.totalAmount,
      paidAmount: vm.paidAmount,
      remainingAmount: vm.remainingAmount,
      bucket: vm.bucket,
      daysLate: vm.daysLate,
    }));

    this.printing.printReport(
      AgingPrint,
      {
        rows,
        title: this.title(),
        // The date the picture was taken. An aging report is only true on a
        // day, and a filed copy with no date on it cannot be placed later.
        asOf: isoDate(new Date().toISOString()),
        bucketOrder: this.buckets,
      },
      `${this.direction()}-aging ${isoDate(new Date().toISOString())}`,
    );
  }

  /**
   * The same rows as a file.
   *
   * Headers are sent in BOTH languages and the renderer picks the active one,
   * so what somebody exports matches what they were reading. The totals row is
   * the renderer's own, summing the numeric columns — the age column is text,
   * so it is skipped without having to say so.
   */
  protected async exportAs(format: ExportFormat): Promise<void> {
    if (!this.hasRows() || this.exporting()) return;
    this.exporting.set(true);

    const label = (key: string) => ({
      ar: this.transloco.translate(key, {}, 'ar'),
      en: this.transloco.translate(key, {}, 'en'),
    });

    try {
      await this.exporter.render(
        {
          name: label(
            this.direction() === 'payables'
              ? 'factory.aging.payablesTitle'
              : 'factory.aging.receivablesTitle',
          ),
          headers: [
            label('factory.aging.fields.reference'),
            label('factory.aging.fields.partner'),
            label('factory.aging.fields.invoiceDate'),
            label('factory.aging.fields.dueDate'),
            label('factory.aging.fields.total'),
            label('factory.aging.fields.paid'),
            label('factory.aging.fields.remaining'),
            label('factory.aging.fields.age'),
          ],
          rows: this.sorted().map((vm) => [
            vm.reference,
            vm.partner || '—',
            vm.invoiceDate,
            vm.dueDate || '—',
            vm.totalAmount,
            vm.paidAmount,
            vm.remainingAmount,
            this.transloco.translate('factory.aging.bucket.' + vm.bucket),
          ]),
        },
        format,
        { fileName: `${this.direction()}-aging-${isoDate(new Date().toISOString())}` },
      );
    } finally {
      this.exporting.set(false);
    }
  }
}
