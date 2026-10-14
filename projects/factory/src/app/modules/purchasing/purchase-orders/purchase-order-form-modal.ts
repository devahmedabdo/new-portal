import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PartnersApi, PurchaseOrdersApi } from '../data-access/purchasing.api';
import {
  PurchaseOrderPayload,
  PurchaseOrderRow,
} from '../data-access/purchasing.models';

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Raise a purchase order — the supplier and the first line.
 *
 * ## Why this is four fields when the order has a grid
 *
 * `createPurchaseOrderSchema` demands a supplier and at least one line, and a
 * mill's commonest order is exactly that: *four hundred tons of recovered paper
 * from this yard.* The warehouse, the reference, the notes and the second through
 * twentieth lines are the buyer's own working-out, done on the order's page with
 * the running total in front of them.
 *
 * The old dialog was that grid inside a modal, plus the read-only rendering of an
 * approved order — one dialog doing three jobs, of which the commonest needed a
 * single row.
 *
 * ## Quantity and price are both per BASE unit
 *
 * A supplier quotes in tons and the ledger holds kilogrammes. A price entered per
 * ton against a kilogramme quantity is out by a thousand and nothing downstream
 * can detect it, so the hint says which is meant.
 *
 * ## The supplier picker is scoped, and that is not cosmetic
 *
 * An order to a customer-only partner is refused with `partnerNotSupplier`, so
 * the list comes from `PartnersApi.suppliers()` rather than a bare
 * `<sa-select api="partners">` — the component concatenates `first_init_filter`
 * with its search string and both begin with `?`, so a scope cannot survive
 * somebody typing.
 *
 * ## Create only
 *
 * There is no `load`. A draft is edited, and an approved order read, on
 * `/purchasing/purchase-orders/:id`.
 */
@Component({
  selector: 'app-purchase-order-form-modal',
  templateUrl: './purchase-order-form-modal.html',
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
    Datepicker,
  ],
  providers: [
    provideFormStore<null, PurchaseOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          expectedDate: fb.control(''),
          itemId: fb.control<ObjectId | null>(null, Validators.required),
          quantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.001),
          ]),
          unitPrice: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0),
          ]),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        /*
         * `orderDate` is deliberately not sent: the server defaults it to today,
         * which is what raising an order means. Back-dating one is the exception
         * and the page has the control for it.
         */
        const body: PurchaseOrderPayload = {
          partnerId: v['partnerId'] as ObjectId,
          expectedDate: String(v['expectedDate'] ?? '') || undefined,
          lines: [
            {
              itemId: v['itemId'] as ObjectId,
              quantity: num(v['quantity']) ?? 0,
              unitPrice: num(v['unitPrice']) ?? 0,
            },
          ],
        };

        return inject(PurchaseOrdersApi).create(body);
      },
      successToastKey: 'factory.purchaseOrders.saved',
      embedded: true,
    }),
  ],
})
export class PurchaseOrderFormModal {

  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    PurchaseOrderRow
  >;
  protected readonly form = this.store.form;

  private readonly destroyRef = inject(DestroyRef);


  constructor() {
  }
}
