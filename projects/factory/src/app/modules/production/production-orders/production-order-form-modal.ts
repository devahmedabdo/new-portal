import {
  ChangeDetectionStrategy,
  Component,
  inject,
} from '@angular/core';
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
import { Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { ProductionOrdersApi } from '../data-access/production.api';
import {
  ProductionOrderPayload,
  ProductionOrderRow,
} from '../data-access/production.models';

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Raise a production order — and nothing more.
 *
 * ## Why this is three fields when the order has twenty
 *
 * An order is raised by whoever took the sale and finished by whoever runs the
 * line, and they are different people working hours apart. Asking the first for
 * a planned start, a shift, a warehouse and three sheet targets means asking
 * them to invent answers they do not have; and invented planning data is worse
 * than none, because the planner then has to work out which fields to believe.
 *
 * So this collects exactly what the SERVER demands — product, line, quantity —
 * and the rest is filled in on the order's own page by the person who knows it.
 * The split is not a UI preference: `createProductionOrderSchema` marks every
 * other field optional, so the two halves of the form were always two jobs.
 *
 * ## Create only
 *
 * There is no `load`, so this is a create form with no edit path. Editing an
 * existing order — and reading one that can no longer be edited — belongs to
 * `/production/production-orders/:id`, which has room for the plan, the
 * targets and the lifecycle actions that a modal never had.
 */
@Component({
  selector: 'app-production-order-form-modal',
  templateUrl: './production-order-form-modal.html',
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
  ],
  providers: [
    provideFormStore<null, ProductionOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          productId: fb.control<ObjectId | null>(null, Validators.required),
          productionLineId: fb.control<ObjectId | null>(null, Validators.required),
          targetQuantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.000001),
          ]),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        /*
         * `orderDate` is deliberately not sent.
         *
         * It is optional on the server, which defaults it to today — and it is
         * also what selects the recipe version, so it is a planning decision
         * rather than a sales one. Left out here, it is set on the order's page
         * by somebody who knows which formula the batch should run.
         */
        const body: ProductionOrderPayload = {
          productId: v['productId'] as ObjectId,
          productionLineId: v['productionLineId'] as ObjectId,
          targetQuantity: num(v['targetQuantity'])!,
        };

        return inject(ProductionOrdersApi).create(body);
      },
      successToastKey: 'factory.productionOrders.saved',
      embedded: true,
    }),
  ],
})
export class ProductionOrderFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    ProductionOrderRow
  >;
  protected readonly form = this.store.form;
}
