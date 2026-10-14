import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { PurchaseOrdersApi } from '../data-access/purchasing.api';
import {
  canApproveOrder,
  canCancelOrder,
  formatQuantity,
  orderIsEditable,
  orderIsReceivable,
  orderProgress,
  orderTone,
  PurchaseOrderEnums,
  PurchaseOrderRow,
} from '../data-access/purchasing.models';
import { PurchaseOrderFormModal } from './purchase-order-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * Purchase orders (`/purchasing/purchase-orders`) — what the factory has
 * committed to buy.
 *
 * ## The progress bar is NOT clamped at 100%
 *
 * An over-delivered order is normal here: recovered paper arrives by the
 * truckload and a load is whatever the weighbridge says. Clamping the bar would
 * hide the variance, which is precisely what a buyer opens this screen to see.
 * So the bar renders past its track and turns a different colour instead.
 *
 * ## `receivedQuantity` can go DOWN
 *
 * It is recomputed from the posted receipts after every post **and every
 * reverse**, so an order can move from `received` back to
 * `partially_received`. Nothing here may treat progress as monotonic — no
 * "once received, always received" shortcut.
 *
 * ## Approve is a commitment, not a save
 *
 * A receipt may only be booked against an approved order, so approving commits
 * the factory to a price. It has its own permission and its own confirmation,
 * and the button is hidden without `purchaseOrdersApprove` — otherwise the
 * primary action on an approved-order workflow 403s.
 *
 * ## The useful action on an approved order is *Receive*
 *
 * Not *Edit* — an approved order is immutable. The row action opens a goods
 * receipt pre-filled from this order, which is the actual next step in the
 * factory's day.
 */
@Component({
  selector: 'app-purchase-orders-page',
  templateUrl: './purchase-orders-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PurchaseOrderRow>({
      fetch: (query) => inject(PurchaseOrdersApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'partner', labelKey: 'factory.partners.supplier' },
        { key: 'orderDate', labelKey: 'factory.purchaseOrders.fields.orderDate' },
        {
          key: 'expectedDate',
          labelKey: 'factory.purchaseOrders.fields.expectedDate',
          hideable: true,
        },
        { key: 'progress', labelKey: 'factory.purchaseOrders.fields.progress' },
        { key: 'totalAmount', labelKey: 'factory.purchaseOrders.fields.totalAmount' },
        { key: 'orderStatus', labelKey: 'factory.purchaseOrders.fields.orderStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.purchaseOrders.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['partnerId', 'orderStatus', 'warehouseId', 'expectedDate'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.purchaseOrders.emptyTitle',
          descriptionKey: 'factory.purchaseOrders.emptyHint',
          actions: [
            {
              labelKey: 'factory.purchaseOrders.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.purchaseOrdersCreate,
              run: () => inject(ModalRouteService).openParam('order', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.purchaseOrders.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PurchaseOrdersPage {
  protected readonly PERM = PERM;
  protected readonly tone = orderTone;
  protected readonly quantity = formatQuantity;
  protected readonly progress = orderProgress;
  protected readonly isEditable = orderIsEditable;
  protected readonly canApprove = canApproveOrder;
  protected readonly canCancel = canCancelOrder;
  protected readonly canReceive = orderIsReceivable;

  private readonly api = inject(PurchaseOrdersApi);
  private readonly store = injectDataTable<PurchaseOrderRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<PurchaseOrderEnums>({ statuses: [] });

  /*
   * The supplier list is `<sa-select api="supplier">` now.
   *
   * It used to be fetched here because `api` could not carry a scope: the
   * component concatenates `extra_url`, `first_init_filter` and the search
   * string, and each begins with `?`, so the second one turned the first into
   * part of its value. `CacheService` joins the fragments with `&` now, and the
   * scope lives on the registered url — `partners/lookup?isSupplier=true`.
   */

  /**
   * Open one order's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split is the
   * point: raising an order is a supplier and a line, while finishing one is the
   * buyer's job — the rest of the lines with a running total beside them — and
   * reading an approved one is a third job again. The old dialog did all three.
   */
  protected openOrder(row: PurchaseOrderRow): void {
    void this.router.navigate(['/purchasing/purchase-orders', row._id]);
  }

  /** `?order=new` only — the create modal. Everything else is the page above. */
  protected readonly orderRoute = injectModalHost().bind({
    param: 'order',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        PurchaseOrderFormModal,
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

  /**
   * Over 100% — an over-delivery.
   *
   * Worth its own styling rather than a clamp: the buyer needs to see that more
   * arrived than was ordered, and a bar pinned at full says the opposite.
   */
  protected isOverDelivered(row: PurchaseOrderRow): boolean {
    return this.progress(row) > 100;
  }

  /** Capped for the CSS width only. The label still shows the true figure. */
  protected barWidth(row: PurchaseOrderRow): number {
    return Math.min(100, this.progress(row));
  }

  /**
   * Commits the order to the supplier.
   *
   * Confirmed, and the message says what it commits: after this the order cannot
   * be edited, and receipts may be booked against its prices.
   */
  protected approve(row: PurchaseOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseOrders.approveTitle',
        messageKey: 'factory.purchaseOrders.approveMessage',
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
          message: this.transloco.translate('factory.purchaseOrders.approved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Refused server-side once anything has been received. */
  protected cancel(row: PurchaseOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseOrders.cancelTitle',
        messageKey: 'factory.purchaseOrders.cancelMessage',
        color: 'error',
        action: () =>
          this.api
            .cancel(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'x',
          message: this.transloco.translate('factory.purchaseOrders.cancelled'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  /**
   * Rebuilds the received quantities from the posted receipts.
   *
   * Idempotent, so it is offered as a repair rather than hidden: an order whose
   * figures look wrong after a crash between two writes is fixed by pressing
   * this, and pressing it twice changes nothing.
   */
  protected recalculate(row: PurchaseOrderRow): void {
    this.api
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.purchaseOrders.recalculated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Opens a goods receipt pre-filled from this order.
   *
   * The actual next step on an approved order, and the reason *Edit* is not
   * offered there: an approved order is immutable, and what the storekeeper
   * wants is to receive against it.
   */
  protected receive(row: PurchaseOrderRow): void {
    void this.router.navigate(['/purchasing/goods-receipts'], {
      queryParams: { receipt: 'new', fromOrder: row._id },
    });
  }

  protected remove(row: PurchaseOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseOrders.deleteTitle',
        messageKey: 'factory.purchaseOrders.deleteMessage',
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
          message: this.transloco.translate('factory.purchaseOrders.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
