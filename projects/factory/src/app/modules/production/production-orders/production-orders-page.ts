import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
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
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { ProductionOrdersApi } from '../data-access/production.api';
import {
  canCancelOrder,
  canReleaseOrder,
  isOverProduced,
  orderIsEditable,
  orderIsRunnable,
  orderProgress,
  orderTone,
  ProductionOrderEnums,
  ProductionOrderRow,
  progressBarWidth,
} from '../data-access/production.models';
import { ProductionOrderFormModal } from './production-order-form-modal';

/**
 * The production board (`/production/production-orders`) — what each line is
 * making, and how far along it is.
 *
 * ## Progress is the column somebody opens this for
 *
 * `producedQuantity` is recomputed from the posted runs, so it goes DOWN when a
 * run reverses. The bar is clamped at 100%; the **label is not** — an
 * over-produced order must look over-produced, the same call the purchase-order
 * screen makes about an over-delivery. Clamping the number hides the variance a
 * planner is looking for.
 *
 * ## The actions follow the lifecycle
 *
 * A draft edits and releases. A released order takes runs — so the useful action
 * there is *Run*, not *Edit*, because the server refuses the edit. An order with
 * production behind it cannot be cancelled: the reels are in the warehouse.
 */
@Component({
  selector: 'app-production-orders-page',
  templateUrl: './production-orders-page.html',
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
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ProductionOrderRow>({
      fetch: (query) => inject(ProductionOrdersApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'product', labelKey: 'factory.productionOrders.fields.product' },
        { key: 'productionLine', labelKey: 'factory.productionLines.title' },
        { key: 'orderDate', labelKey: 'factory.productionOrders.fields.orderDate' },
        { key: 'progress', labelKey: 'factory.productionOrders.fields.progress' },
        { key: 'waste', labelKey: 'factory.productionOrders.fields.waste', hideable: true },
        { key: 'recipe', labelKey: 'factory.recipes.title', hideable: true },
        { key: 'orderStatus', labelKey: 'factory.productionOrders.fields.orderStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.productionOrders.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['orderStatus', 'productionLineId', 'productId'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.productionOrders.emptyTitle',
          descriptionKey: 'factory.productionOrders.emptyHint',
          actions: [
            {
              labelKey: 'factory.productionOrders.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.productionOrdersCreate,
              run: () => inject(ModalRouteService).openParam('order', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.productionOrders.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ProductionOrdersPage {
  protected readonly PERM = PERM;
  protected readonly tone = orderTone;
  protected readonly quantity = formatQuantity;
  protected readonly progress = orderProgress;
  protected readonly barWidth = progressBarWidth;
  protected readonly isOverProduced = isOverProduced;
  protected readonly isEditable = orderIsEditable;
  protected readonly canRelease = canReleaseOrder;
  protected readonly canCancel = canCancelOrder;
  protected readonly isRunnable = orderIsRunnable;

  private readonly router = inject(Router);
  private readonly api = inject(ProductionOrdersApi);
  private readonly store = injectDataTable<ProductionOrderRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Open a new run sheet against this order.
   *
   * Navigated here rather than through a `routerLink` on the button, and the
   * reason is not style. `sa-btn` emits the REAL DOM event through
   * `(clicked)`, so the `stopPropagation()` the row needs — to stop the
   * table's `(rowClick)` opening the order underneath — also stops the event
   * bubbling to the host element where `RouterLink` listens. The button
   * rendered, the tooltip worked, and clicking it did nothing whatsoever.
   *
   * `?run=new` opens the modal on the runs page; `?orderId=` is what
   * pre-selects this order inside it, so the operator lands on a sheet that
   * already knows what it is for.
   */
  protected recordRun(row: ProductionOrderRow): void {
    void this.router.navigate(['/production/production-runs'], {
      queryParams: { run: 'new', orderId: row._id },
    });
  }

  protected readonly enums = signal<ProductionOrderEnums>({ statuses: [] });

  /**
   * Open one order's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split is the
   * point: creating an order is three fields somebody in sales fills in without
   * leaving the list, while finishing one is the planner's whole job — the
   * start time, the shift, the sheet targets, the scaled recipe beside them.
   * A modal that held both was one dialog doing two jobs.
   */
  protected openOrder(row: ProductionOrderRow): void {
    void this.router.navigate(['/production/production-orders', row._id]);
  }

  /** `?order=new` only — the create modal. Editing lives on the page above. */
  protected readonly orderRoute = injectModalHost().bind({
    param: 'order',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ProductionOrderFormModal,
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

  /** Commits the line to the batch. Its own permission, deliberately. */
  protected release(row: ProductionOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productionOrders.releaseTitle',
        messageKey: 'factory.productionOrders.releaseMessage',
        color: 'success',
        action: () =>
          this.api
            .release(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.productionOrders.released'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected cancel(row: ProductionOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productionOrders.cancelTitle',
        messageKey: 'factory.productionOrders.cancelMessage',
        color: 'warning',
        action: () =>
          this.api
            .cancel(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'x',
          message: this.transloco.translate('factory.productionOrders.cancelled'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  /** Idempotent — it repairs a gap rather than creating one. */
  protected recalculate(row: ProductionOrderRow): void {
    this.api
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.productionOrders.recalculated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: ProductionOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productionOrders.deleteTitle',
        messageKey: 'factory.productionOrders.deleteMessage',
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
          message: this.transloco.translate('factory.productionOrders.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
