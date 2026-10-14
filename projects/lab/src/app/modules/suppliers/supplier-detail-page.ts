import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Paginated } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, BreadcrumbProvider, Btn, Icon, Kpi, Loading, TooltipDirective } from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';
import { catchError, distinctUntilChanged, filter, forkJoin, map, of, switchMap, tap } from 'rxjs';

import { ObjectId } from '../../core/models/lis.models';
import { PERM } from '../../core/permissions/perm-keys';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { ExpenseFormModal, ExpenseModalData } from '../accounting/expenses/expense-form-modal';
import { ExpensesApi } from '../accounting/data-access/accounting.api';
import { ExpenseRow, localDay } from '../accounting/data-access/accounting.models';
import { SupplierBillsApi } from '../accounting/supplier-bills/data-access/supplier-bills.api';
import {
  SupplierBalance,
  SupplierBillRow,
  billBadge,
  billRemaining,
} from '../accounting/supplier-bills/data-access/supplier-bills.models';
import { SupplierBillDetailModal } from '../accounting/supplier-bills/supplier-bill-detail-modal';
import { SupplierBillFormModal } from '../accounting/supplier-bills/supplier-bill-form-modal';
import { SuppliersApi } from './data-access/suppliers.api';
import {
  SupplierPeriod,
  SupplierRef,
  SupplierRow,
  SupplierSummary,
  supplierState,
} from './data-access/suppliers.models';
import { SupplierFormModal } from './supplier-form-modal';

/** One category of the summary, with its share of the period worked out. */
export interface SupplierCategoryLine {
  key: string;
  name: string | null;
  total: number;
  count: number;
  /** Whole percent of the period's total; null when the period spent nothing. */
  share: number | null;
}

/**
 * What this page is showing, provided on the page so the expenses list's
 * `fetch` — which runs in the page's injector, before the component exists —
 * can read the supplier it is scoped to, and so an expense dialog opened from
 * the list's empty state refreshes the same figures a row's does.
 */
@Injectable()
export class SupplierPageState {
  private readonly modals = inject(ModalService);

  readonly id = signal<ObjectId | null>(null);
  readonly supplier = signal<SupplierRow | null>(null);
  /** Bumped whenever an expense dialog closes: the list and the figures refetch. */
  readonly changed = signal(0);

  /** Only a live, active supplier can be named on a NEW expense — the server refuses the rest. */
  readonly canRecord = computed(() => {
    const supplier = this.supplier();
    return !!supplier && supplierState(supplier) === 'active';
  });

  /** `new` (linked to this supplier) or an expense id. */
  openExpense(value: string): void {
    const supplier = this.supplier();
    const data: ExpenseModalData =
      value === 'new' && supplier && this.canRecord() ? { value, supplier: refOf(supplier) } : { value };
    this.modals
      .open(ExpenseFormModal, { data }, 'top')
      .closed.subscribe(() => this.changed.update((count) => count + 1));
  }
}

/** The supplier as an expense row carries it. */
function refOf(supplier: SupplierRow): SupplierRef {
  return {
    _id: supplier._id,
    name: supplier.name,
    code: supplier.code,
    isActive: supplier.isActive,
    status: supplier.status,
  };
}

/**
 * An applied date range (ISO instants of the viewer's days, as the date filter
 * emits them) as the whole days the summary takes. The filter snaps both ends
 * to the day, so the viewer's calendar day of each instant IS the day picked.
 */
export function periodOfRange(range: { from?: string; to?: string } | undefined): SupplierPeriod {
  const day = (value?: string) => (value ? localDay(new Date(value)) : null);
  return { from: day(range?.from), to: day(range?.to) };
}

/**
 * One supplier (`/suppliers/:id`): its card, what was spent with it, and the
 * expenses that name it.
 *
 * **One period governs both halves.** It is the list's own `expenseDate`
 * filter — the standard `<app-date-range-filter>`, drawn inline on the
 * spending card — and the summary reads the same applied range back from the
 * list's store. So the figures and the rows under them can never be asking
 * about different windows, the period survives a reload (it is in the URL like
 * any filter), and an empty period reads as "nothing matched" rather than "no
 * expenses yet".
 *
 * **It opens on the supplier's whole history.** The summary's window is
 * optional on the server for exactly this page: the first question about a
 * supplier is what has been spent with it, and on what. "This year" would show
 * zero for a supplier last used in December — a supplier page that reads as
 * empty when it is not.
 *
 * The spending half needs `expenses:view` as well (the figures ARE expenses);
 * without it the card stands alone. `liveDocument()` is not used: a supplier is
 * a directory entry, not a document with a lifecycle.
 *
 * `paramMap`, not a snapshot: the router reuses this page from one supplier to
 * the next.
 */
@Component({
  selector: 'app-supplier-detail-page',
  templateUrl: './supplier-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    RouterLink,
    MoneyPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Alert,
    Badge,
    Btn,
    Icon,
    Kpi,
    Loading,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    SupplierPageState,
    ...provideModal(),
    provideDataTable<ExpenseRow>({
      /** Scoped to the supplier on the page — not a filter the user set, so not counted as one. */
      fetch: (query) => {
        const id = inject(SupplierPageState).id();
        if (!id || !inject(PermissionsService).has(PERM.expensesView)) {
          return of<Paginated<ExpenseRow>>({ items: [], pagination: null });
        }
        return inject(ExpensesApi).list({ ...query, columns: { ...query.columns, supplier: id } });
      },

      headerKeys: [
        { key: 'expenseDate', labelKey: 'lis.expenses.fields.date', fixed: true },
        { key: 'code', labelKey: 'lis.expenses.fields.code', hideable: true },
        { key: 'category', labelKey: 'lis.expenses.fields.category' },
        { key: 'amount', labelKey: 'lis.expenses.fields.amount' },
        { key: 'method', labelKey: 'lis.expenses.fields.method' },
        { key: 'payee', labelKey: 'lis.expenses.fields.payee', hideable: true },
        { key: 'reference', labelKey: 'lis.expenses.fields.reference', hideable: true },
      ],

      limiter: true,
      search: { placeholder: 'lis.expenses.searchPlaceholder' },
      // One field, applied as it is picked: it is also the summary's period.
      filter: { active: true, manual: false, columns: ['expenseDate'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.suppliers.detail.expensesEmptyTitle',
          descriptionKey: 'lis.suppliers.detail.expensesEmptyHint',
        },
        filtered: {
          titleKey: 'lis.suppliers.detail.nothingInPeriod',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SupplierDetailPage {
  protected readonly PERM = PERM;

  private readonly api = inject(SuppliersApi);
  private readonly route = inject(ActivatedRoute);
  private readonly modals = inject(ModalService);
  private readonly permissions = inject(PermissionsService);
  /*
   * The root `PageHeadService`: the route's trail stops at "Suppliers", and the
   * trailing crumb — the page's title — is the supplier's own name.
   */
  private readonly breadcrumb = inject(BreadcrumbProvider);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly state = inject(SupplierPageState);
  protected readonly expenses = injectDataTable<ExpenseRow>();

  /** The figures ARE expenses: `GET /suppliers/:id/summary` needs `expenses:view` too. */
  protected readonly canSeeSpending = this.permissions.has(PERM.expensesView);

  // ----- what is owed to it: its bills -----------------------------------------
  private readonly billsApi = inject(SupplierBillsApi);
  /** Read off the bills endpoints, so it needs `supplier-bills:view` alone. */
  protected readonly canSeeBills = this.permissions.has(PERM.supplierBillsView);
  protected readonly owed = signal<SupplierBalance | null>(null);
  protected readonly bills = signal<SupplierBillRow[]>([]);
  protected readonly billsFailed = signal(false);
  protected readonly today = localDay();
  protected readonly billRemaining = billRemaining;
  protected readonly billBadge = billBadge;

  protected readonly supplier = this.state.supplier;
  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);

  protected readonly summary = signal<SupplierSummary | null>(null);
  protected readonly summaryLoading = signal(false);
  protected readonly summaryFailed = signal(false);

  /** Active, retired, or deleted since (a deleted one opens only for `suppliers:view_deleted`). */
  protected readonly standing = computed(() => supplierState(this.supplier()));

  /** The period the list is filtered on — and so the one the figures are for. */
  protected readonly period = computed<SupplierPeriod>(() =>
    periodOfRange(this.expenses.currentQuery().ranges?.['expenseDate']),
  );
  protected readonly hasPeriod = computed(() => !!(this.period().from || this.period().to));

  protected readonly categories = computed<SupplierCategoryLine[]>(() => {
    const summary = this.summary();
    if (!summary) return [];
    return summary.categories.map((line, index) => ({
      key: line.category ?? `none-${index}`,
      name: line.name ?? null,
      total: line.total,
      count: line.count,
      // Multiply before dividing: (x / total) * 100 rounds exact halves the wrong way.
      share: summary.total > 0 ? Math.round((line.total * 100) / summary.total) : null,
    }));
  });

  /** What the summary is asked for; the same ask twice is one request. */
  private readonly ask = computed(() => ({
    id: this.state.id(),
    ...this.period(),
    changed: this.state.changed(),
  }));

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id')),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        const switching = this.state.id() !== null;
        this.state.id.set(id);
        this.state.supplier.set(null);
        this.summary.set(null);
        this.owed.set(null);
        this.bills.set([]);
        this.load();
        this.loadBills();
        // The first fetch reads the id itself; a supplier reached from another one refetches.
        if (switching) this.expenses.reload();
      });

    toObservable(this.ask)
      .pipe(
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        filter((ask) => !!ask.id && this.canSeeSpending),
        tap(() => {
          this.summaryLoading.set(true);
          this.summaryFailed.set(false);
        }),
        switchMap((ask) =>
          this.api.summary(ask.id!, { from: ask.from, to: ask.to }).pipe(
            catchError(() => {
              this.summaryFailed.set(true);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((summary) => {
        this.summary.set(summary);
        this.summaryLoading.set(false);
      });

    // An expense saved from this page moves the list as well as the figures —
    // and a bill's balance, when the expense was one of its payments.
    let seen = this.state.changed();
    effect(() => {
      const changed = this.state.changed();
      if (changed === seen) return;
      seen = changed;
      untracked(() => {
        this.expenses.revalidate();
        this.loadBills();
      });
    });
  }

  /**
   * What is owed to this supplier now, and its latest bills. The balance is
   * `GET /supplier-bills/outstanding?supplier=` — the server's sums; a supplier
   * owed nothing is simply absent from it.
   */
  protected loadBills(): void {
    const id = this.state.id();
    if (!id || !this.canSeeBills) return;
    this.billsFailed.set(false);
    forkJoin({
      outstanding: this.billsApi.outstanding({ supplier: id }),
      bills: this.billsApi.list({ columns: { supplier: id } }),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ outstanding, bills }) => {
          this.owed.set(outstanding.suppliers[0] ?? { count: 0, billed: 0, paid: 0, remaining: 0, open: 0, overdue: 0, nextDue: null });
          this.bills.set(bills.items ?? []);
        },
        error: () => this.billsFailed.set(true),
      });
  }

  /**
   * A payment is an expense: the owed figures, the spending figures and the
   * list all move — at once when money is paid (`onChange`), and again when the
   * dialog closes, however it is closed.
   */
  protected openBill(id: string): void {
    const bump = () => this.state.changed.update((count) => count + 1);
    this.modals
      .open(SupplierBillDetailModal, { data: { billId: id, onChange: bump } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => bump());
  }

  /** A new bill for this supplier — only while it can be named on one (live and active). */
  protected newBill(): void {
    const supplier = this.supplier();
    if (!supplier) return;
    this.modals
      .open(
        SupplierBillFormModal,
        { data: { value: 'new', supplier: { _id: supplier._id, name: supplier.name, code: supplier.code, isActive: supplier.isActive, status: supplier.status } } },
        'top',
      )
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.loadBills();
      });
  }

  protected load(): void {
    const id = this.state.id();
    if (!id) return;
    this.loading.set(true);
    this.loadError.set(false);
    this.api
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (supplier) => {
          this.state.supplier.set(supplier);
          this.breadcrumb.dynamicLabel.set(supplier.name || supplier.code);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(true);
        },
      });
  }

  protected retrySummary(): void {
    this.state.changed.update((count) => count + 1);
  }

  protected edit(): void {
    const id = this.state.id();
    if (!id) return;
    this.modals
      .open(SupplierFormModal, { data: { value: id } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.load();
      });
  }

  protected categoryName(row: ExpenseRow): string {
    return typeof row.category === 'string' ? '—' : (row.category?.name ?? '—');
  }
}
