import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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
import { SalesOrdersApi } from '../data-access/sales.api';
import { SalesOrderPayload, SalesOrderRow } from '../data-access/sales.models';

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Take a sales order — the customer and the first line.
 *
 * ## Why this is four fields when the order has a grid
 *
 * `createSalesOrderSchema` demands a customer and at least one line. What it
 * does not demand — the delivery terms, the payment terms, the despatch
 * warehouse, the per-line required dates and widths — is the commercial detail
 * that is agreed over a call and keyed once, not the thing somebody types while
 * a customer is still on the phone.
 *
 * So the dialog takes the order, and the rest is filled in on the order's own
 * page beside the running total and the delivery progress. See
 * {@link SalesOrderDetailsPage}.
 *
 * ## The price is per BASE unit, and zero is legal
 *
 * A customer buys in tons and the ledger holds kilogrammes; a price entered per
 * ton against a kilogramme quantity is out by a thousand. **Zero is a real
 * price** — a free sample is a real despatch — so the control accepts it rather
 * than treating it as blank.
 *
 * ## Create only
 *
 * There is no `load`. A draft is completed, and a confirmed order read, on
 * `/sales/sales-orders/:id`.
 */
@Component({
  selector: 'app-sales-order-form-modal',
  templateUrl: './sales-order-form-modal.html',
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
    provideFormStore<null, SalesOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          requiredDate: fb.control(''),

          itemId: fb.control<ObjectId | null>(null, Validators.required),
          quantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.001),
          ]),
          // Zero is legal: a free sample is a real despatch.
          unitPrice: fb.control<number | null>(0, [
            Validators.required,
            Validators.min(0),
          ]),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        /*
         * `orderDate` is not sent: the server defaults it to today, which is
         * what taking an order means. Back-dating one is the exception and the
         * page has the control for it.
         */
        const body: SalesOrderPayload = {
          partnerId: v['partnerId'] as ObjectId,
          requiredDate: String(v['requiredDate'] ?? '').trim() || undefined,
          lines: [
            {
              itemId: v['itemId'] as ObjectId,
              quantity: num(v['quantity'])!,
              unitPrice: num(v['unitPrice']) ?? 0,
            },
          ],
        };

        return inject(SalesOrdersApi).create(body);
      },
      successToastKey: 'factory.salesOrders.saved',
      embedded: true,
    }),
  ],
})
export class SalesOrderFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, SalesOrderRow>;
  protected readonly form = this.store.form;
}
