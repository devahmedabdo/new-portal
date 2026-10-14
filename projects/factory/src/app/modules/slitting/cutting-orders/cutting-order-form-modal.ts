import { DIALOG_DATA } from '@angular/cdk/dialog';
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
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { CuttingOrdersApi } from '../data-access/slitting.api';
import { CuttingOrderPayload, CuttingOrderRow } from '../data-access/slitting.models';

interface CutModalData {
  value: string;
  /** Pre-selects the reel when a lot screen sends somebody here to slit it. */
  parentLotId?: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Raise a cutting order — **which reel, and the first cut off it**.
 *
 * ## Why the pattern is not here
 *
 * `createCuttingOrderSchema` demands a parent reel and at least one line. What
 * it does NOT demand is `cuttingPatternId`, which is provenance only — the lines
 * are what actually get cut, and the pattern is a convenience that generates
 * them.
 *
 * Generating them means calling `POST /cutting-orders/plan`, reading back what
 * fits and what is left over as trim, and adjusting. That is a planning
 * conversation with the server, and it wants the whole width of a page and the
 * trim figure in front of the planner — not a dialog. So the dialog raises the
 * order against one cut, and the plan is worked out on the order's own page.
 * See {@link CuttingOrderDetailsPage}.
 *
 * ## Width is MILLIMETRES, and the parent's width is the budget
 *
 * Every roll's width plus the trim must fit inside the reel it comes off. The
 * page shows the arithmetic live; here there is one cut, so there is nothing yet
 * to overrun.
 *
 * ## Create only
 *
 * There is no `load`. A draft is planned, and a posted order read, on
 * `/slitting/cutting-orders/:id`.
 */
@Component({
  selector: 'app-cutting-order-form-modal',
  templateUrl: './cutting-order-form-modal.html',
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
    Alert,
  ],
  providers: [
    provideFormStore<null, CuttingOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<CutModalData>(DIALOG_DATA);

        return fb.group({
          parentLotId: fb.control<ObjectId | null>(
            (data.parentLotId as ObjectId) ?? null,
            Validators.required,
          ),
          machineId: fb.control<ObjectId | null>(null),
          cuttingDate: fb.control(today()),

          itemId: fb.control<ObjectId | null>(null, Validators.required),
          width: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(1),
          ]),
          count: fb.control<number | null>(1, [Validators.required, Validators.min(1)]),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        const body: CuttingOrderPayload = {
          parentLotId: v['parentLotId'] as ObjectId,
          machineId: (v['machineId'] as ObjectId) || undefined,
          cuttingDate: String(v['cuttingDate'] ?? '').trim() || undefined,
          lines: [
            {
              itemId: v['itemId'] as ObjectId,
              width: num(v['width'])!,
              count: Math.max(1, Math.trunc(num(v['count']) ?? 1)),
              // Absent, not zero: the server derives the weight from the width,
              // and a zero here would be a claim rather than a gap.
            },
          ],
        };

        return inject(CuttingOrdersApi).create(body);
      },
      successToastKey: 'factory.cuttingOrders.saved',
      embedded: true,
    }),
  ],
})
export class CuttingOrderFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    CuttingOrderRow
  >;
  protected readonly form = this.store.form;
}
