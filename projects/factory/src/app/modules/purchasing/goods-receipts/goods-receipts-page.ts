import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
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
import { GoodsReceiptsApi } from '../data-access/purchasing.api';
import {
  canReverseReceipt,
  formatQuantity,
  GoodsReceiptEnums,
  GoodsReceiptRow,
  receiptIsEditable,
  receiptTone,
} from '../data-access/purchasing.models';
import { GoodsReceiptFormModal } from './goods-receipt-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * Goods receipts (`/purchasing/goods-receipts`) — the gate log.
 *
 * ## It defaults to nothing and shows everything
 *
 * An arrivals screen is about now, so the list is newest-first (the server's own
 * default). It is deliberately NOT filtered to today by default: a receipt keyed
 * yesterday and still a draft is exactly what somebody opens this screen to
 * finish, and a date filter would hide it.
 *
 * ## Post and Reverse need `goodsReceiptsPost`
 *
 * A separate grant from `create`: weighing a truck at the gate and committing the
 * load to the ledger are routinely two people. Hidden without it, or the primary
 * action 403s for a gatekeeper who can key a receipt.
 *
 * ## Reversing does not remove anything
 *
 * It reverses the stock movement — leaving BOTH movements in the ledger, because
 * they net to zero only together — and puts the order back to awaiting the
 * quantity. The receipt keeps its row with `receiptStatus: 'reversed'`, so this
 * list must show reversed receipts rather than hiding them.
 *
 * ## `?fromOrder=` pre-fills from a purchase order
 *
 * The purchase-orders screen navigates here with an order id, which is the real
 * next step on an approved order. The modal reads it.
 */
@Component({
  selector: 'app-goods-receipts-page',
  templateUrl: './goods-receipts-page.html',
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
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<GoodsReceiptRow>({
      fetch: (query) => inject(GoodsReceiptsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'receiptDate', labelKey: 'factory.goodsReceipts.fields.receiptDate' },
        { key: 'partner', labelKey: 'factory.partners.supplier' },
        { key: 'vehicleNo', labelKey: 'factory.goodsReceipts.fields.vehicleNo', hideable: true },
        { key: 'netWeight', labelKey: 'factory.goodsReceipts.fields.netWeight' },
        { key: 'accepted', labelKey: 'factory.goodsReceipts.fields.accepted' },
        { key: 'totalAmount', labelKey: 'factory.goodsReceipts.fields.totalAmount' },
        { key: 'receiptStatus', labelKey: 'factory.goodsReceipts.fields.receiptStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // `code`, `reference`, `vehicleNo`, `driverName` server-side — a plate
      // number is how somebody finds the load they are standing next to.
      search: { placeholder: 'factory.goodsReceipts.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['partnerId', 'receiptStatus', 'purchaseOrderId', 'receiptDate'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.goodsReceipts.emptyTitle',
          descriptionKey: 'factory.goodsReceipts.emptyHint',
          actions: [
            {
              labelKey: 'factory.goodsReceipts.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.goodsReceiptsCreate,
              run: () => inject(ModalRouteService).openParam('receipt', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.goodsReceipts.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class GoodsReceiptsPage {
  protected readonly PERM = PERM;
  protected readonly tone = receiptTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = receiptIsEditable;
  protected readonly canReverse = canReverseReceipt;

  private readonly api = inject(GoodsReceiptsApi);
  private readonly store = injectDataTable<GoodsReceiptRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<GoodsReceiptEnums>({ statuses: [] });

  /* Scoped by the registry now: `<sa-select api="supplier">`. */

  /**
   * Deep-linkable create/view modal: `?receipt=new` or `?receipt=<id>`.
   *
   * `?fromOrder=<id>` pre-fills a new receipt from a purchase order — the route
   * the purchase-orders screen uses for its *Receive* action.
   */
  /**
   * Open one receipt's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split follows
   * the delivery itself: the gate books the truck in, and the weighbridge and
   * the grading happen minutes or hours later. A dialog demanding all of it at
   * once got the parts nobody had yet as zeros.
   */
  protected openReceipt(row: GoodsReceiptRow): void {
    void this.router.navigate(['/purchasing/goods-receipts', row._id]);
  }

  protected readonly receiptRoute = injectModalHost().bind({
    param: 'receipt',
    open: (value: unknown) => {
      const fromOrder =
        this.router.routerState.snapshot.root.queryParamMap.get('fromOrder') ??
        undefined;

      const ref = this.modalService.open(
        GoodsReceiptFormModal,
        { data: { value, fromOrder } },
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

  /** The accepted total — what actually entered stock off this truck. */
  protected acceptedOf(row: GoodsReceiptRow): number {
    return (row.lines ?? []).reduce(
      (sum, line) => sum + (line.acceptedQuantity ?? 0),
      0,
    );
  }

  /**
   * Whether anything was deducted or rejected off this load.
   *
   * Worth a marker in the list: a receipt where nothing was refused is the
   * ordinary case, and the ones that need reading are the exceptions.
   */
  protected hasShortfall(row: GoodsReceiptRow): boolean {
    return (row.lines ?? []).some(
      (line) => (line.deductionQuantity ?? 0) > 0 || (line.rejectedQuantity ?? 0) > 0,
    );
  }

  /**
   * Books the load into stock.
   *
   * Confirmed, because it is the point of no return: after this the receipt is
   * immutable, the lots exist, and the only way back is a reversal that leaves
   * both movements in the ledger.
   *
   * Every interesting server error surfaces here rather than on save — the
   * weighbridge cross-check, the order's approval state, the ledger's own rules.
   * The toast carries the server's translated message.
   */
  protected post(row: GoodsReceiptRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.goodsReceipts.postTitle',
        messageKey: 'factory.goodsReceipts.postMessage',
        color: 'success',
        action: () =>
          this.api
            .post(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.goodsReceipts.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Un-receives the load.
   *
   * The confirmation says both rows stay — a user expecting a delete will
   * otherwise report the original as a bug.
   */
  protected reverse(row: GoodsReceiptRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.goodsReceipts.reverseTitle',
        messageKey: 'factory.goodsReceipts.reverseMessage',
        color: 'warning',
        action: () =>
          this.api
            .reverse(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'undo',
          message: this.transloco.translate('factory.goodsReceipts.reversed'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  /** Follows the receipt to the movement it produced. */
  protected openMovement(row: GoodsReceiptRow): void {
    if (!row.stockMovementId) return;
    void this.router.navigate(['/inventory/stock-movements'], {
      queryParams: { movement: row.stockMovementId },
    });
  }

  /** Drafts only. A posted receipt refuses DELETE server-side as well. */
  protected remove(row: GoodsReceiptRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.goodsReceipts.deleteTitle',
        messageKey: 'factory.goodsReceipts.deleteMessage',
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
          message: this.transloco.translate('factory.goodsReceipts.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
