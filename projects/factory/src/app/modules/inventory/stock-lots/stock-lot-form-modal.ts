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
import { Alert, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { StockLotsApi } from '../data-access/stock.api';
import { StockLotPayload, StockLotRow } from '../data-access/stock.models';

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Open a lot — and nothing more.
 *
 * ## Why this is three fields when a lot has twenty-five
 *
 * A lot is created at the moment a parcel arrives or comes off the machine, by
 * whoever is standing next to it: this reel, this many kilogrammes, this hall.
 * Its grade, its gsm, its width, its moisture, its supplier's own lot number and
 * its quality decision are all things somebody establishes AFTERWARDS, usually
 * with an instrument in their hand and usually not at the same desk.
 *
 * The old form asked for all of it at once — twenty-five controls in a modal,
 * with a measurement block whose every field was optional. Asking for a
 * measurement nobody has taken yet does not get it filled in correctly; it gets
 * it filled in with a guess, and a guessed moisture reading is worse than a
 * blank one because quality control is the comparison of the measurement against
 * the specification.
 *
 * So this collects exactly what `createStockLotSchema` demands — item, quantity,
 * warehouse — plus the optional code, which is the one thing that CANNOT be
 * added later: the reel number is written on the reel, and a lot that has
 * already been given `LOT-00042` cannot be renamed to `JR-2026-00125` without
 * orphaning the label somebody stuck on it.
 *
 * Everything else is filled in on the lot's own page — see
 * {@link LotDetailsPage}, which has room for the measured actuals beside the
 * item's specification, the quality decision, and the trace.
 *
 * ## Create only
 *
 * There is no `load`, so this has no edit path. Editing a lot — and reading one
 * whose identity fields the server refuses to change — belongs to
 * `/inventory/stock-lots/:id`.
 */
@Component({
  selector: 'app-stock-lot-form-modal',
  templateUrl: './stock-lot-form-modal.html',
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
    provideFormStore<null, StockLotRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          code: fb.control(''),
          itemId: fb.control<ObjectId | null>(null, Validators.required),
          initialQuantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.001),
          ]),
          warehouseId: fb.control<ObjectId | null>(null, Validators.required),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        /*
         * `producedAt` is deliberately not sent: the server defaults it to now,
         * which is right for a lot being keyed as it arrives. A lot being
         * back-dated into an opening count is the exception, and the page has
         * the control for it.
         */
        const body: StockLotPayload = {
          itemId: v['itemId'] as ObjectId,
          initialQuantity: num(v['initialQuantity'])!,
          warehouseId: v['warehouseId'] as ObjectId,
        };

        const code = String(v['code'] ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(StockLotsApi).create(body);
      },
      successToastKey: 'factory.stockLots.saved',
      embedded: true,
    }),
  ],
})
export class StockLotFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, StockLotRow>;
  protected readonly form = this.store.form;
}
