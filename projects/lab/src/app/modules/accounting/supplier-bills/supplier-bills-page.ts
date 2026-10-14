import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Kpi, Option, Select, ToastService } from '@space/ui';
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
import { catchError, of } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { SupplierRef, supplierOf } from '../../suppliers/data-access/suppliers.models';
import { localDay } from '../data-access/accounting.models';
import { SupplierBillsApi } from './data-access/supplier-bills.api';
import {
  OutstandingBills,
  SUPPLIER_BILL_STATUSES,
  SupplierBillRow,
  billBadge,
  billRemaining,
} from './data-access/supplier-bills.models';
import { SupplierBillDetailModal } from './supplier-bill-detail-modal';
import { SupplierBillFormModal } from './supplier-bill-form-modal';

/**
 * Supplier bills (`/supplier-bills`) — what the laboratory OWES (API guide §6.5.2).
 *
 * The question the page answers first is "how much do we owe, and to whom":
 * the outstanding totals and the suppliers owed most, from
 * `GET /supplier-bills/outstanding` — the server's sums, never added up here.
 * Under them, every bill with what is left on it; a bill opens its payments and
 * the form that pays it.
 *
 * A bill is a debt, not money that moved: the daily closing counts its
 * PAYMENTS, which are expenses, on the days they were paid.
 */
@Component({
  selector: 'app-supplier-bills-page',
  templateUrl: './supplier-bills-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Select,
    Option,
    Btn,
    Badge,
    Kpi,
    HasPermDirective,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SupplierBillRow>({
      fetch: (query) => inject(SupplierBillsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.supplierBills.fields.code', fixed: true },
        { key: 'supplier', labelKey: 'lis.supplierBills.fields.supplier' },
        { key: 'billDate', labelKey: 'lis.supplierBills.fields.billDate' },
        { key: 'dueDate', labelKey: 'lis.supplierBills.fields.dueDate', hideable: true },
        { key: 'amount', labelKey: 'lis.supplierBills.fields.amount' },
        { key: 'paidAmount', labelKey: 'lis.supplierBills.fields.paid', hideable: true },
        { key: 'remaining', labelKey: 'lis.supplierBills.fields.remaining' },
        { key: 'billStatus', labelKey: 'lis.supplierBills.fields.status' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.supplierBills.searchPlaceholder' },
      filter: { active: true, columns: ['supplier', 'billStatus', 'billDate'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.supplierBills.emptyTitle',
          descriptionKey: 'lis.supplierBills.emptyHint',
          actions: [
            {
              labelKey: 'lis.supplierBills.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.supplierBillsCreate,
              // Through the page's `?bill=` host, so the totals refresh when it closes.
              run: () =>
                void inject(Router).navigate([], { queryParams: { bill: 'new' }, queryParamsHandling: 'merge' }),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.supplierBills.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SupplierBillsPage {
  protected readonly PERM = PERM;
  protected readonly statuses = SUPPLIER_BILL_STATUSES;
  protected readonly today = localDay();
  protected readonly billRemaining = billRemaining;
  protected readonly billBadge = billBadge;

  private readonly api = inject(SupplierBillsApi);
  protected readonly store = injectDataTable<SupplierBillRow>();
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Who is owed — the server's totals. Null until they arrive; failing leaves the list to stand alone. */
  protected readonly outstanding = signal<OutstandingBills | null>(null);

  /** A refetch of the totals is in flight — the cards dim rather than blank. */
  protected readonly outstandingLoading = signal(false);

  /**
   * Deep-linkable: `?bill=<id>` opens a bill, `?bill=new` the form.
   *
   * The totals follow the money as it moves: a payment inside the dialog
   * refreshes them at once (`onChange`), and so does closing it, however it is
   * closed — the X and a click outside close with no result, which used to
   * leave the cards showing what was owed before the payment.
   */
  protected readonly billRoute = injectModalHost().bind({
    param: 'bill',
    open: (value: unknown) => {
      const ref =
        value === 'new'
          ? this.modals.open(SupplierBillFormModal, { data: { value: 'new' } }, 'top')
          : this.modals.open(SupplierBillDetailModal, { data: { billId: value, onChange: () => this.refresh() } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refresh());
      return ref;
    },
  });

  constructor() {
    this.loadOutstanding();
  }

  protected supplierOf(row: SupplierBillRow): SupplierRef | null {
    return supplierOf(row.supplier as SupplierRef);
  }

  /** A soft delete — refused while the bill has payments: delete those first. */
  protected remove(row: SupplierBillRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.supplierBills.deleteTitle',
        messageKey: 'lis.supplierBills.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.supplierBills.deleted'),
          type: 'error',
        });
        this.refresh();
      });
  }

  private refresh(): void {
    this.store.revalidate();
    this.loadOutstanding();
  }

  /** The server's totals. A failed refetch keeps the last ones on screen. */
  private loadOutstanding(): void {
    this.outstandingLoading.set(true);
    this.api
      .outstanding()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((outstanding) => {
        this.outstandingLoading.set(false);
        if (outstanding || !this.outstanding()) this.outstanding.set(outstanding);
      });
  }
}
