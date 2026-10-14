import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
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

import { PERM } from '../../../core/permissions/perm-keys';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { SalesOrdersApi } from '../data-access/sales.api';
import {
  canApproveOrder,
  canCancelOrder,
  isOverDelivered,
  orderIsEditable,
  orderTone,
  outstandingOf,
  progressOf,
  SalesOrderEnums,
  SalesOrderLine,
  SalesOrderRow,
} from '../data-access/sales.models';
import { SalesOrderFormModal } from './sales-order-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * The order book (`/sales/orders`) — what the factory has committed to sell.
 *
 * ## Progress is per LINE, and it is not clamped
 *
 * A `partially_delivered` order with one line complete and another untouched is
 * the commonest real state, so a single figure for the order would hide it. And
 * over-delivery is real — a reel weighs what it weighs — so the **bar** is
 * clamped at 100% while the **label** is not. Clipping the number would hide the
 * variance a salesman opens this screen for.
 *
 * ## Delivered can go DOWN
 *
 * It is recomputed net of posted returns. Nothing here may treat it as
 * monotonic: an order that reads complete while two reels sit back in the
 * warehouse is exactly the report this arithmetic exists to prevent.
 *
 * ## Approve and Cancel are one permission, and it is not `update`
 *
 * Committing the factory to a price and a date is not the same act as writing
 * the order down. Both are gated on `erp_sales_orders:approve`.
 */
@Component({
  selector: 'app-sales-orders-page',
  templateUrl: './sales-orders-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    DateRangeFilter,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SalesOrderRow>({
      fetch: (query) => inject(SalesOrdersApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'partner', labelKey: 'factory.salesOrders.fields.customer' },
        { key: 'orderDate', labelKey: 'factory.salesOrders.fields.orderDate' },
        {
          key: 'requiredDate',
          labelKey: 'factory.salesOrders.fields.requiredDate',
          hideable: true,
        },
        { key: 'progress', labelKey: 'factory.salesOrders.fields.progress' },
        { key: 'outstanding', labelKey: 'factory.salesOrders.fields.outstanding' },
        { key: 'totalAmount', labelKey: 'factory.salesOrders.fields.totalAmount' },
        { key: 'reference', labelKey: 'factory.salesOrders.fields.reference', hideable: true },
        { key: 'orderStatus', labelKey: 'factory.salesOrders.fields.orderStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.salesOrders.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['orderStatus', 'partnerId', 'warehouseId', 'orderDate'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.salesOrders.emptyTitle',
          descriptionKey: 'factory.salesOrders.emptyHint',
          actions: [
            {
              labelKey: 'factory.salesOrders.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.salesOrdersCreate,
              run: () => inject(ModalRouteService).openParam('order', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.salesOrders.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SalesOrdersPage {
  protected readonly PERM = PERM;
  protected readonly tone = orderTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = orderIsEditable;
  protected readonly canApprove = canApproveOrder;
  protected readonly canCancel = canCancelOrder;

  private readonly api = inject(SalesOrdersApi);
  private readonly store = injectDataTable<SalesOrderRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<SalesOrderEnums>({ statuses: [] });

  /**
   * Open one record's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL: taking an order is a customer and a line, while the terms, the warehouse and the delivery progress are the account manager's job afterwards. A dialog
   * holding both jobs asked for answers nobody had yet.
   */
  protected openOrder(row: SalesOrderRow): void {
    void this.router.navigate(['/sales/sales-orders', row._id]);
  }

  protected readonly orderRoute = injectModalHost().bind({
    param: 'order',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        SalesOrderFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));
  }

  /** Ordered across every line, in the base unit. */
  protected ordered(row: SalesOrderRow): number {
    return (row.lines ?? []).reduce(
      (total, line) => total + (Number(line.quantity) || 0),
      0,
    );
  }

  protected delivered(row: SalesOrderRow): number {
    return (row.lines ?? []).reduce(
      (total, line) => total + (Number(line.deliveredQuantity) || 0),
      0,
    );
  }

  /** What the customer is still owed. Never negative. */
  protected outstanding(row: SalesOrderRow): number {
    return (row.lines ?? []).reduce(
      (total, line) => total + outstandingOf(line),
      0,
    );
  }

  /** NOT clamped — see the class note. */
  protected progress(row: SalesOrderRow): number {
    const ordered = this.ordered(row);
    if (!ordered) return 0;
    return Math.round((this.delivered(row) * 100 * 10) / ordered) / 10;
  }

  /** What the bar draws. Clamped, because a bar cannot exceed its track. */
  protected barWidth(row: SalesOrderRow): number {
    return Math.min(100, Math.max(0, this.progress(row)));
  }

  /** Any line that has had more than it asked for. Flagged, never corrected. */
  protected hasOverDelivery(row: SalesOrderRow): boolean {
    return (row.lines ?? []).some((line: SalesOrderLine) => isOverDelivered(line));
  }

  protected lineProgress(line: SalesOrderLine): number {
    return progressOf(line);
  }

  protected approve(row: SalesOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.salesOrders.approveTitle',
        messageKey: 'factory.salesOrders.approveMessage',
        color: 'success',
        action: () =>
          this.api
            .approve(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.salesOrders.approved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Refused by the server once anything has shipped — and it says so. */
  protected cancel(row: SalesOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.salesOrders.cancelTitle',
        messageKey: 'factory.salesOrders.cancelMessage',
        color: 'warning',
        action: () =>
          this.api
            .cancel(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'undo',
          message: this.transloco.translate('factory.salesOrders.cancelled'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  /**
   * Rebuilds the delivered totals from the posted documents.
   *
   * Quiet, secondary, and safe to press twice: a recomputation is idempotent and
   * repairs a gap, which is the whole reason the figure is derived.
   */
  protected recalculate(row: SalesOrderRow): void {
    this.api
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.salesOrders.recalculated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: SalesOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.salesOrders.deleteTitle',
        messageKey: 'factory.salesOrders.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.salesOrders.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
