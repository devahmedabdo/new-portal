import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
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
import { MaintenanceOrdersApi } from '../data-access/maintenance.api';
import {
  MaintenanceOrderRow,
  maintenanceIsEditable,
  maintenanceTone,
  orderTotalCost,
  priorityTone,
} from '../data-access/maintenance.models';
import { MaintenanceOrderFormModal } from './maintenance-order-form-modal';
import { CompleteMaintenanceModal } from './complete-maintenance-modal';

/**
 * The work-order board (`/maintenance/maintenance-orders`).
 *
 * ## Completing is not an edit, and the screen keeps them apart
 *
 * A draft, scheduled or in-progress order edits freely and moves nothing.
 * Completing it **issues the spare parts** through the stock ledger and, with
 * auto-posting on, writes to the books — so it has its own dialog, its own
 * permission (`approve`) and its own button colour.
 *
 * A PATCH cannot reach `completed` or `cancelled`; the server refuses it. That
 * is why the status is not an editable column here.
 *
 * ## The total is summed here and shown apart everywhere else
 *
 * Parts from the ledger, labour as hours × rate, contractors on their own. "We
 * spent forty thousand on maintenance" is a useless sentence; "thirty of it went
 * to one contractor" is the beginning of a negotiation.
 */
@Component({
  selector: 'app-maintenance-orders-page',
  templateUrl: './maintenance-orders-page.html',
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
    DateRangeFilter,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<MaintenanceOrderRow>({
      fetch: (query) => inject(MaintenanceOrdersApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'machine', labelKey: 'factory.machines.title' },
        { key: 'type', labelKey: 'factory.maintenanceOrders.fields.type' },
        { key: 'priority', labelKey: 'factory.maintenanceOrders.fields.priority' },
        { key: 'maintenanceStatus', labelKey: 'factory.common.fields.status' },
        {
          key: 'scheduledFor',
          labelKey: 'factory.maintenanceOrders.fields.scheduledFor',
          hideable: true,
        },
        { key: 'cost', labelKey: 'factory.maintenanceOrders.fields.totalCost' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.maintenanceOrders.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['machineId', 'maintenanceType', 'maintenanceStatus', 'priority', 'scheduledFor'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.maintenanceOrders.emptyTitle',
          descriptionKey: 'factory.maintenanceOrders.emptyHint',
          actions: [
            {
              labelKey: 'factory.maintenanceOrders.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.maintenanceOrdersCreate,
              run: () => inject(ModalRouteService).openParam('order', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.maintenanceOrders.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class MaintenanceOrdersPage {
  protected readonly PERM = PERM;
  protected readonly tone = maintenanceTone;
  protected readonly priorityTone = priorityTone;
  protected readonly isEditable = maintenanceIsEditable;
  protected readonly totalCost = orderTotalCost;

  private readonly api = inject(MaintenanceOrdersApi);
  private readonly router = inject(Router);
  private readonly store = injectDataTable<MaintenanceOrderRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<{
    types: string[];
    priorities: string[];
    statuses: string[];
  }>({ types: [], priorities: [], statuses: [] });

  /** Deep-linkable create/edit modal: `?order=new` or `?order=<id>`. */
  protected readonly orderRoute = injectModalHost().bind({
    param: 'order',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        MaintenanceOrderFormModal,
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
   * A row opens the ORDER, not a form.
   *
   * The board is read to answer "what is this job and what did it cost", and
   * only sometimes to change it — so the click goes to the page, and editing
   * stays on the row action and the page button that open the modal.
   */
  protected openOrder(row: MaintenanceOrderRow): void {
    void this.router.navigate(['/maintenance/maintenance-orders', row._id]);
  }

  /** Only a plan can be completed, and only one with something still to do. */
  protected canComplete(row: MaintenanceOrderRow): boolean {
    return maintenanceIsEditable(row);
  }

  /** Refused once parts are issued, and on a completed order. */
  protected canCancel(row: MaintenanceOrderRow): boolean {
    return maintenanceIsEditable(row) && !row.stockMovementId;
  }

  /**
   * Completing opens a dialog rather than firing straight away.
   *
   * It is the point at which spare parts leave the store, and the dialog is
   * where the labour hours and any contractor cost are keyed — figures nobody
   * has until the job is finished, which is exactly why they are not on the
   * create form's critical path.
   */
  protected complete(row: MaintenanceOrderRow): void {
    const ref = this.modalService.open(
      CompleteMaintenanceModal,
      { data: { order: row } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.store.revalidate();
    });
  }

  protected cancel(row: MaintenanceOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.maintenanceOrders.cancelTitle',
        messageKey: 'factory.maintenanceOrders.cancelMessage',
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
          message: this.transloco.translate('factory.maintenanceOrders.cancelled'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: MaintenanceOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.maintenanceOrders.deleteTitle',
        messageKey: 'factory.maintenanceOrders.deleteMessage',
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
          message: this.transloco.translate('factory.maintenanceOrders.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
