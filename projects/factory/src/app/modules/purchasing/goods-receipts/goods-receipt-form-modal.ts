import { DIALOG_DATA } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { WeighingTicketsApi } from '../../devices/data-access/devices.api';
import { WeighingTicketRow } from '../../devices/data-access/devices.models';
import {
  GoodsReceiptsApi,
  PurchaseOrdersApi,
} from '../data-access/purchasing.api';
import {
  GoodsReceiptPayload,
  GoodsReceiptRow,
  PurchaseOrderRow,
} from '../data-access/purchasing.models';

interface ReceiptModalData {
  value: string;
  /** Pre-fills a new receipt from an approved purchase order. */
  fromOrder?: string;
}

/**
 * Open a goods receipt — who delivered, against what, and which weighing.
 *
 * ## Why the weighbridge is NOT here
 *
 * The old dialog was the densest screen in the app: the truck, the two weighings,
 * and a line grid carrying four quantity columns, a moisture reading, a price, a
 * warehouse and a supplier lot number — all inside a modal.
 *
 * But a delivery is not keyed in one sitting. The truck is booked in at the gate;
 * it is weighed loaded, tipped, and weighed empty; the load is graded and the
 * deductions agreed. Those are separate moments, minutes or hours apart, and a
 * form that demands all of them at once gets the ones nobody has yet filled in
 * with zeros — and a zero deduction on wet recovered paper is a supplier being
 * paid for water.
 *
 * So this opens the receipt as a DRAFT with what is known at the gate, and the
 * weighbridge, the deductions and the rejections are recorded on the receipt's
 * own page as they happen. See {@link GoodsReceiptDetailsPage}.
 *
 * ## The LOAD is not described here, and that is the point
 *
 * This asked for one item, one quantity and one warehouse, so a lorry carrying
 * four grades got a receipt with an invented first line that somebody then had
 * to correct. Nobody has sorted the load at the barrier — that happens as it is
 * tipped and graded, which is minutes or hours later and on a different screen.
 *
 * So the draft is opened with what IS known at the gate — who delivered,
 * against which order, and the weighing — and this navigates straight to the
 * receipt's own page, where the lines are added as the load is understood. The
 * server accepts a draft with no lines and refuses to POST one, which is where
 * that rule belongs.
 *
 * ## `?fromOrder=` pre-fills the supplier and the order
 *
 * The *Receive* action on an approved purchase order. It no longer scopes an
 * item picker, because there is no longer one here; the receipt's page does
 * that, where the items are actually chosen.
 *
 * ## Create only
 *
 * There is no `load`. A draft is completed, and a posted receipt read, on
 * `/purchasing/goods-receipts/:id`.
 */
@Component({
  selector: 'app-goods-receipt-form-modal',
  templateUrl: './goods-receipt-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Alert,
  ],
  providers: [
    provideFormStore<null, GoodsReceiptRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<ReceiptModalData>(DIALOG_DATA);

        return fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          purchaseOrderId: fb.control<ObjectId | null>(data.fromOrder ?? null),

          /*
           * The gate ticket, when the load was weighed.
           *
           * Optional and it must stay optional: a delivery of chemicals in
           * drums is counted, not weighed, and demanding a ticket for one would
           * be the screen insisting on a scale that was never involved.
           */
          weighingTicketId: fb.control<ObjectId | null>(null),
          vehicleNo: fb.control(''),

        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        /*
         * The deduction and the rejection are deliberately absent, not sent as
         * zero. The schema has no `.default(0)` precisely so an absent figure
         * means "not agreed yet" rather than "agreed at nothing" — and a zero
         * deduction on wet recovered paper is a supplier paid for water.
         */
        const body: GoodsReceiptPayload = {
          partnerId: v['partnerId'] as ObjectId,
          purchaseOrderId: (v['purchaseOrderId'] as ObjectId) || undefined,
          weighingTicketId: (v['weighingTicketId'] as ObjectId) || undefined,
          /*
           * Sent anyway, and DISCARDED server-side when a ticket is named.
           *
           * Not conditionally omitted here: the rule that the ticket wins
           * belongs in one place, and it is the server — a client that decides
           * for itself which fields to suppress is a second implementation of
           * the same rule, free to disagree with the first.
           */
          vehicleNo: String(v['vehicleNo'] ?? '').trim() || undefined,
          /*
           * No lines, deliberately.
           *
           * A lorry carries several grades and nobody has sorted them at the
           * barrier. Asking for one item here produced a receipt with an
           * invented first line that had to be corrected afterwards — so the
           * draft is opened with what IS known at the gate, and the load is
           * described on the receipt's own page as it is unloaded and graded.
           *
           * The server accepts a draft with none and refuses to POST one, which
           * is where that rule belongs.
           */
        };

        const router = inject(Router);

        /*
         * Straight to the receipt's own page.
         *
         * The point of this modal being short is that the work continues
         * elsewhere — the lines, the deductions, the rejections. Closing back
         * onto the list would leave somebody to hunt for the draft they just
         * made and open it themselves, every single time.
         *
         * `tap`, so the save bar still sees the created row and reports the
         * success it is about to navigate away from.
         */
        return inject(GoodsReceiptsApi)
          .create(body)
          .pipe(
            tap((created) =>
              router.navigate(['/purchasing/goods-receipts', created._id]),
            ),
          );
      },
      successToastKey: 'factory.goodsReceipts.saved',
      embedded: true,
    }),
  ],
})
export class GoodsReceiptFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    GoodsReceiptRow
  >;
  protected readonly form = this.store.form;

  private readonly data = inject<ReceiptModalData>(DIALOG_DATA);
  private readonly orders = inject(PurchaseOrdersApi);
  private readonly weighing = inject(WeighingTicketsApi);
  private readonly destroyRef = inject(DestroyRef);


  /**
   * The supplier the order picker is scoped to.
   *
   * The list itself comes from `<sa-select api="purchase-orders">` now, so it
   * goes through the cache like every other dropdown — and, more to the point,
   * it is DROPPED when anything writes to purchase orders. Fetched by hand it
   * was a list nothing could invalidate: approve an order in another tab and
   * this picker went on offering the state it first saw.
   */
  protected readonly supplierId = signal<ObjectId | null>(null);

  /**
   * The scope, as the picker's `extra_url`.
   *
   * Empty until a supplier is chosen — and the picker is DISABLED until then,
   * because an unscoped list would offer orders belonging to somebody else and
   * the save refuses those.
   */
  protected readonly orderScope = computed(() =>
    this.supplierId() ? `?partnerId=${this.supplierId()}` : '',
  );

  /**
   * The chosen order, when there is one.
   *
   * Held because it scopes the item picker: the server refuses a line whose item
   * is not on the named order, so offering one would be offering a save that
   * fails.
   */
  protected readonly order = signal<PurchaseOrderRow | null>(null);

  /**
   * Closed weighings no document has taken yet.
   *
   * Fetched here rather than driven by `<sa-select api="…">`, and the reason is
   * the SHAPE rather than the scope: `/linkable` answers with whole tickets, not
   * `{ _id, label }` rows, because the option has to show the plate, the net and
   * the time. Two trucks from one supplier on one morning are otherwise
   * indistinguishable in a dropdown, and picking the wrong one puts another
   * load's weight on this receipt.
   */
  protected readonly tickets = signal<WeighingTicketRow[]>([]);

  /**
   * The ticket the operator picked, whole.
   *
   * Straight off `<sa-select>`'s `selectedData()`, so the summary below the
   * picker reads the row the control is holding rather than searching `tickets`
   * from the template on every change-detection pass.
   */
  protected readonly chosenTicket = signal<WeighingTicketRow | null>(null);

  constructor() {
    this.loadTickets();

    // Opened from an approved order — the *Receive* action on that screen.
    if (this.data.fromOrder) this.loadOrder(this.data.fromOrder, true);
  }

  private loadTickets(): void {
    this.weighing
      .linkable('inbound')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => this.tickets.set(rows ?? []),
        // An empty picker is the honest result of a failure here: the receipt
        // can still be saved with the weights left blank, which is exactly what
        // an unweighed delivery does.
        error: () => this.tickets.set([]),
      });
  }

  /** What a ticket reads as in the dropdown: plate, net, and when it left. */
  protected ticketLabel(ticket: WeighingTicketRow): string {
    const at = ticket.secondWeight?.at
      ? new Date(ticket.secondWeight.at).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    return `${ticket.vehiclePlate} — ${ticket.netWeight ?? '—'} ${
      ticket.weightUnit ?? 'KG'
    }${at ? ' · ' + at : ''}`;
  }

  /**
   * A ticket was picked: show what it will contribute, and suggest the quantity.
   *
   * The net is a SUGGESTION written into a field the operator may change, not a
   * derived value — a load arriving wet is received at its net and then deducted
   * for moisture, and a quantity nobody can edit would make that impossible.
   * The net is NOT written into a quantity here any more — there is no line on
   * this form to write it into. It is shown, and the receipt's own page is
   * where the load is split across however many grades came off the lorry.
   */
  protected onTicketChange(ticket: WeighingTicketRow | null): void {
    this.chosenTicket.set(ticket);
  }

  private loadOrder(orderId: ObjectId, prefill = false): void {
    this.orders
      .get(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((order) => {
        this.order.set(order);
        if (!prefill) return;

        this.form.patchValue({
          partnerId: order.partnerId,
          purchaseOrderId: order._id,
        });
        this.supplierId.set(order.partnerId);
      });
  }

  /** A changed supplier changes which orders are available, and voids the chosen one. */
  protected onSupplierChange(): void {
    this.form.get('purchaseOrderId')!.setValue(null);
    this.order.set(null);
    // Moves the picker's `extra_url`, which is what re-scopes its list.
    this.supplierId.set(this.form.get('partnerId')!.value as ObjectId | null);
  }

  protected onOrderChange(): void {
    const orderId = this.form.get('purchaseOrderId')!.value as ObjectId | null;

    if (!orderId) {
      this.order.set(null);
      return;
    }
    this.loadOrder(orderId);
  }
}
