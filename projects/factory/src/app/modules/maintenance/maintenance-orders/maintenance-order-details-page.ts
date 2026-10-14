import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { switchMap } from 'rxjs';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Column,
  Kpi,
  Loading,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';

import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';
import { PrintingService } from '../../../shared/print/printing.service';
import { MoneyPipe } from '../../../shared/money.pipe';
import { ViewField } from '../../../shared/view-field/view-field';
import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { MaintenanceOrdersApi } from '../data-access/maintenance.api';
import {
  MaintenanceOrderRow,
  maintenanceIsEditable,
  maintenanceTone,
  orderTotalCost,
  priorityTone,
} from '../data-access/maintenance.models';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { CompleteMaintenanceModal } from './complete-maintenance-modal';
import { MaintenanceOrderFormModal } from './maintenance-order-form-modal';

/**
 * One work order (`/maintenance/maintenance-orders/:id`).
 *
 * ## It is a RECORD with buttons, not a second form
 *
 * The editable fields already have a form — the modal the board opens — and a
 * page that grew its own copy would be two field sets to keep in step, which is
 * how a screen ends up saving something the other one cannot express. So this
 * page renders the order as text (`app-view-field`) and hands editing to the
 * modal it already has. The rule it follows is the app's: **a screen with
 * nothing to save shows values, not inputs**.
 *
 * ## Completing is the commit point, and it is not an edit
 *
 * A draft, scheduled or in-progress order is a plan: it moves nothing and costs
 * nothing. Completing it **issues the spare parts through the stock ledger** and,
 * with auto-posting on, writes to the books. That is why it is a separate
 * button with a separate permission (`approve`) and its own dialog — the one
 * that collects the labour hours and the contractor's invoice, figures nobody
 * has until the job is finished.
 *
 * ## The costs are shown apart, because they answer different questions
 *
 * `partsCost` comes from the LEDGER at the moment of issue — the moving average
 * the store actually held, not the item's standard cost — while labour is hours
 * × rate and the external cost is somebody's invoice. A single total hides the
 * one comparison maintenance is judged on: what this machine costs in parts
 * against what it costs in people.
 */
@Component({
  selector: 'app-maintenance-order-details-page',
  templateUrl: './maintenance-order-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    LiveDocumentBanner,
    Card,
    Kpi,
    Badge,
    Btn,
    Alert,
    Loading,
    Table,
    Column,
    ViewField,
    TooltipDirective,
    MoneyPipe,
  ],
  providers: [...provideModal()],
})
export class MaintenanceOrderDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = maintenanceTone;
  protected readonly priorityTone = priorityTone;

  private readonly api = inject(MaintenanceOrdersApi);
  private readonly printing = inject(PrintingService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<MaintenanceOrderRow | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);

  /** A plan can still be changed; a completed or cancelled order cannot. */
  protected readonly editable = computed(() => maintenanceIsEditable(this.row()));

  /** Refused once the parts have been issued — that is stock, not a plan. */
  protected readonly canCancel = computed(
    () => this.editable() && !this.row()?.stockMovementId,
  );

  protected readonly labourCost = computed(() => {
    const order = this.row();
    if (!order) return 0;
    return Math.round((order.labourHours ?? 0) * (order.labourRate ?? 0) * 100) / 100;
  });

  protected readonly totalCost = computed(() => {
    const order = this.row();
    return order ? orderTotalCost(order) : 0;
  });

  /**
   * Keeps the page current while somebody else works on the same order — see
   * `liveDocument`. Nothing here is unsaved, so it never has to ask.
   */
  protected readonly live = liveDocument({
    type: 'erp_maintenance_orders',
    reload: () => this.load(),
    dirty: () => false,
  });

  constructor() {
    /*
     * `paramMap`, not `snapshot`: the router reuses this component when one
     * order links to another, and a snapshot would keep showing the first id
     * while the URL said otherwise.
     */
    this.route.paramMap
      .pipe(
        switchMap((params) => {
          this.loading.set(true);
          this.failed.set(false);
          return this.api.get(params.get('id') as ObjectId);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (order) => {
          this.row.set(order);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected load(): void {
    const id = this.row()?._id ?? (this.route.snapshot.paramMap.get('id') as ObjectId);
    if (!id) return;
    this.api
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (order) => this.row.set(order) });
  }

  /** Editing goes through the board's own modal — one field set, not two. */
  protected edit(): void {
    const order = this.row();
    if (!order) return;
    const ref = this.modalService.open(
      MaintenanceOrderFormModal,
      { data: { value: String(order._id) } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.load();
    });
  }

  /**
   * The commit point: the parts leave the store and the order closes.
   *
   * A dialog rather than a button that fires, because the hours and any
   * contractor cost are keyed here — and because it is the moment stock moves.
   */
  protected complete(): void {
    const order = this.row();
    if (!order) return;
    const ref = this.modalService.open(
      CompleteMaintenanceModal,
      { data: { order } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.load();
    });
  }

  protected cancel(): void {
    const order = this.row();
    if (!order || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.maintenanceOrders.cancelTitle',
        messageKey: 'factory.maintenanceOrders.cancelMessage',
        color: 'error',
        action: () => this.api.cancel(order._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          message: this.transloco.translate('factory.maintenanceOrders.cancelled'),
          type: 'success',
        });
        this.load();
      });
  }

  protected removeDoc(): void {
    const order = this.row();
    if (!order || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.maintenanceOrders.deleteTitle',
        messageKey: 'factory.maintenanceOrders.deleteMessage',
        color: 'error',
        action: () => this.api.remove(order._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          message: this.transloco.translate('factory.maintenanceOrders.deleted'),
          type: 'success',
        });
        void this.router.navigate(['/maintenance/maintenance-orders']);
      });
  }

  /**
   * The sheet that goes to the machine.
   *
   * Offered in every state: a plan prints as the instruction (with a banner
   * saying it is not done yet) and a completed order prints as the record. It
   * prints from the id, so the printer re-reads the detail — a list row has
   * fewer fields than the sheet needs.
   */
  protected printDoc(): void {
    const order = this.row();
    if (order) this.printing.printMaintenanceOrder(order._id);
  }

  /** What one part line cost, at the price the LEDGER charged for it. */
  protected partCost(part: { quantity: number; unitCost?: number }): number {
    return Math.round((part.quantity ?? 0) * (part.unitCost ?? 0) * 100) / 100;
  }
}
