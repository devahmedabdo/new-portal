import { DIALOG_DATA } from '@angular/cdk/dialog';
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
import { forkJoin } from 'rxjs';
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
import { ItemsApi } from '../../inventory/data-access/inventory.api';
import { DeliveryNotesApi, SalesOrdersApi } from '../data-access/sales.api';
import {
  DeliveryNotePayload,
  DeliveryNoteRow,
  SalesOrderRow,
} from '../data-access/sales.models';

interface NoteModalData {
  value: string;
  /** Pre-fills a despatch from a confirmed sales order. */
  fromOrder?: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Open a delivery note — who it goes to, against what, and the first line.
 *
 * ## Why the weighbridge is not here
 *
 * A despatch is not keyed in one sitting, for the same reason a goods receipt
 * is not: the note is raised when the load is picked, the lorry is weighed empty
 * and full at the gate, and the customer's signature comes back later. The old
 * dialog asked for all of it at once and got the parts nobody had yet as blanks.
 *
 * So this opens the note as a DRAFT, and the weighbridge, the carrier and the
 * receipt signature are recorded on the note's own page as they happen. See
 * {@link DeliveryNoteDetailsPage}.
 *
 * ## A tracked item must name its LOT, and that is the ledger's rule
 *
 * The schema does not say so — the stock ledger does, when the movement posts.
 * The lot picker therefore lives on the page beside the line grid, where a
 * picker fed by `/stock-lots/available` can offer only reels that exist.
 *
 * ## `?fromOrder=` pre-fills, and then scopes
 *
 * Opened from a confirmed sales order, the form fills in the customer and the
 * order, and the item picker is restricted to that order's items — the server
 * refuses any other.
 *
 * ## Create only
 *
 * There is no `load`. A draft is completed, and a posted note read, on
 * `/sales/delivery-notes/:id`.
 */
@Component({
  selector: 'app-delivery-note-form-modal',
  templateUrl: './delivery-note-form-modal.html',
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
    provideFormStore<null, DeliveryNoteRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<NoteModalData>(DIALOG_DATA);

        return fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          salesOrderId: fb.control<ObjectId | null>((data.fromOrder as ObjectId) ?? null),
          vehicleNo: fb.control(''),

          itemId: fb.control<ObjectId | null>(null, Validators.required),
          quantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.001),
          ]),
          warehouseId: fb.control<ObjectId | null>(null),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        const body: DeliveryNotePayload = {
          partnerId: v['partnerId'] as ObjectId,
          salesOrderId: (v['salesOrderId'] as ObjectId) || undefined,
          vehicleNo: String(v['vehicleNo'] ?? '').trim() || undefined,
          lines: [
            {
              itemId: v['itemId'] as ObjectId,
              quantity: num(v['quantity'])!,
              warehouseId: (v['warehouseId'] as ObjectId) || undefined,
            },
          ],
        };

        return inject(DeliveryNotesApi).create(body);
      },
      successToastKey: 'factory.deliveryNotes.saved',
      embedded: true,
    }),
  ],
})
export class DeliveryNoteFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, DeliveryNoteRow>;
  protected readonly form = this.store.form;

  private readonly data = inject<NoteModalData>(DIALOG_DATA);
  private readonly orders = inject(SalesOrdersApi);
  private readonly items = inject(ItemsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly order = signal<SalesOrderRow | null>(null);

  /**
   * The items this note may name, WITH their codes.
   *
   * `null` means "no restriction" — the collection-sale case, where the ordinary
   * `api="items"` picker is shown instead. A sales order line carries `itemId`
   * and nothing else, so the codes are resolved per distinct id: rendering raw
   * ObjectIds would be a picker nobody can use, which is worse than no scope.
   */
  protected readonly allowedItems = signal<{ _id: ObjectId; label: string }[] | null>(null);

  protected readonly hasOrder = computed(() => !!this.order());

  constructor() {
    if (this.data.fromOrder) this.loadOrder(this.data.fromOrder, true);
  }

  private loadOrder(orderId: ObjectId, prefill = false): void {
    this.orders
      .get(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((order) => {
        this.order.set(order);
        this.resolveOrderItems(order);
        if (!prefill) return;

        this.form.patchValue({
          partnerId: order.partnerId,
          salesOrderId: order._id,
          warehouseId: order.warehouseId ?? null,
          itemId: order.lines?.[0]?.itemId ?? null,
          // `quantity` is NOT pre-filled: what is loaded onto the lorry is
          // picked and weighed, never assumed from what was ordered.
        });
      });
  }

  /** One request per DISTINCT item on the order — usually one or two. */
  private resolveOrderItems(order: SalesOrderRow): void {
    const ids = [...new Set((order.lines ?? []).map((line) => String(line.itemId)))];
    if (!ids.length) {
      this.allowedItems.set([]);
      return;
    }

    forkJoin(ids.map((id) => this.items.get(id)))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) =>
          this.allowedItems.set(
            items.map((item) => ({ _id: item._id, label: item.code ?? String(item._id) })),
          ),
        // Unresolvable names mean no usable scope; fall back to the open picker
        // rather than render a list of ObjectIds.
        error: () => this.allowedItems.set(null),
      });
  }

  /** A changed customer changes which orders are available, and voids the chosen one. */
  protected onCustomerChange(): void {
    this.form.get('salesOrderId')!.setValue(null);
    this.form.get('itemId')!.setValue(null);
    this.order.set(null);
    this.allowedItems.set(null);
  }

  protected onOrderChange(): void {
    const orderId = this.form.get('salesOrderId')!.value as ObjectId | null;
    // A changed order invalidates an item chosen under the old one.
    this.form.get('itemId')!.setValue(null);

    if (!orderId) {
      this.order.set(null);
      this.allowedItems.set(null);
      return;
    }
    this.loadOrder(orderId);
  }
}
