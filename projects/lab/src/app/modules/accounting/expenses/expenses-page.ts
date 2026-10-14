import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Card, Option, Select, ToastService } from '@space/ui';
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

import { EXPENSE_METHODS } from '../../../core/models/lis.enums';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { SupplierRef, supplierOf, supplierState } from '../../suppliers/data-access/suppliers.models';
import { ExpensesApi } from '../data-access/accounting.api';
import { ExpenseRow, ExpenseSummary, localDay, monthStart } from '../data-access/accounting.models';
import { ExpenseFormModal } from './expense-form-modal';

/** How many of the month's categories the summary names before it stops. */
const NAMED_CATEGORIES = 4;

/**
 * Expenses (`/expenses`) — API guide section 6.5.
 *
 * What the laboratory paid out, newest business day first, with this month's
 * total and its largest categories above the list — read from the server's
 * summary, never added up here from a page of rows.
 *
 * Filtered by the day the money left (`expenseDate`, as exact instants of the
 * viewer's days), category, method, branch and supplier; exported to Excel with
 * the same query. The supplier column reads the row's POPULATED supplier, so one
 * retired or deleted since still names its expenses — marked as such. The full period report is `/expenses/summary`, and deleted expenses
 * are restored from `/expenses/deleted`.
 *
 * An expense on a closed day is read-only on the server; the form shows the
 * refusal under its date, and a delete's confirm shows it in the dialog.
 */
@Component({
  selector: 'app-expenses-page',
  templateUrl: './expenses-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Card,
    Select,
    Option,
    Btn,
    Badge,
    HasPermDirective,
    DatePipe,
    MoneyPipe,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ExpenseRow>({
      fetch: (query) => inject(ExpensesApi).list(query),

      headerKeys: [
        { key: 'expenseDate', labelKey: 'lis.expenses.fields.date', fixed: true },
        { key: 'code', labelKey: 'lis.expenses.fields.code', hideable: true },
        { key: 'category', labelKey: 'lis.expenses.fields.category' },
        { key: 'amount', labelKey: 'lis.expenses.fields.amount' },
        { key: 'method', labelKey: 'lis.expenses.fields.method' },
        { key: 'supplier', labelKey: 'lis.expenses.fields.supplier', hideable: true },
        { key: 'payee', labelKey: 'lis.expenses.fields.payee', hideable: true },
        { key: 'reference', labelKey: 'lis.expenses.fields.reference', hideable: true },
        { key: 'branch', labelKey: 'lis.expenses.fields.branch', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.expenses.searchPlaceholder' },
      filter: { active: true, columns: ['expenseDate', 'category', 'method', 'branch', 'supplier'] },
      export: { path: ExpensesApi.PATH, title: 'lis.expenses.title' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.expenses.emptyTitle',
          descriptionKey: 'lis.expenses.emptyHint',
          actions: [
            {
              labelKey: 'lis.expenses.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.expensesCreate,
              run: () => inject(ModalService).open(ExpenseFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.expenses.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExpensesPage {
  protected readonly PERM = PERM;
  protected readonly methods = EXPENSE_METHODS;
  protected readonly NAMED_CATEGORIES = NAMED_CATEGORIES;
  /** The supplier lookup (the filter) and the supplier pages need it. */
  protected readonly canSeeSuppliers = inject(PermissionsService).has(PERM.suppliersView);

  private readonly api = inject(ExpensesApi);
  private readonly store = injectDataTable<ExpenseRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** This month so far, by category. */
  protected readonly month = signal<ExpenseSummary | null>(null);

  /** Deep-linkable create/edit: `?expense=new` or `?expense=<id>`. */
  protected readonly expenseRoute = injectModalHost().bind({
    param: 'expense',
    open: (value: unknown) => {
      const ref = this.modalService.open(ExpenseFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.changed();
      });
      return ref;
    },
  });

  constructor() {
    this.loadMonth();
  }

  protected categoryName(row: ExpenseRow): string {
    return typeof row.category === 'string' ? '—' : (row.category?.name ?? '—');
  }

  /** The populated supplier, or null when the expense names none. */
  protected supplierOf(row: ExpenseRow): SupplierRef | null {
    return supplierOf(row.supplier);
  }

  /** `inactive` / `deleted` for a supplier no longer offered for new expenses; null otherwise. */
  protected supplierFlag(supplier: SupplierRef): 'inactive' | 'deleted' | null {
    const state = supplierState(supplier);
    return state === 'active' ? null : state;
  }

  /** The populated branch, or null for a lab-wide expense. */
  protected branchOf(row: ExpenseRow): Extract<ExpenseRow['branch'], { name: unknown }> | null {
    return row.branch && typeof row.branch !== 'string' ? row.branch : null;
  }

  /** Soft delete — refused by the server on a closed day, and said so in the dialog. */
  protected remove(row: ExpenseRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.expenses.deleteTitle',
        messageKey: 'lis.expenses.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.expenses.deleted'),
          type: 'error',
        });
        this.changed();
      });
  }

  private changed(): void {
    this.store.revalidate();
    this.loadMonth();
  }

  private loadMonth(): void {
    const today = localDay();
    this.api
      .summary(monthStart(today), today, 'category')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => this.month.set(summary),
        error: (error: unknown) => {
          this.month.set(null);
          if (error instanceof ApiError && error.status !== 403) {
            this.toaster.show({ icon: 'circle-warning', message: error.message, type: 'error' });
          }
        },
      });
  }
}
