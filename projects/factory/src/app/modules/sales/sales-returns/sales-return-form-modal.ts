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
import { Alert, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { SalesReturnsApi } from '../data-access/sales.api';
import {
  ReturnDisposition,
  SalesReturnPayload,
  SalesReturnRow,
} from '../data-access/sales.models';

interface ReturnModalData {
  value: string;
  /** Pre-fills a return from the delivery note it came back against. */
  noteId?: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Book a sales return — who sent it back, why, and the first line.
 *
 * ## The reason is REQUIRED, and it is the point of the document
 *
 * `createSalesReturnSchema` marks `reason` as a non-empty string, alone among
 * the free-text fields. A return with no reason is a stock movement nobody can
 * account for later: the whole value of the record is answering *why did twelve
 * tons come back*, and a blank there makes the return report a list of
 * quantities with no story.
 *
 * ## A return is NOT a reversal of the delivery
 *
 * The goods physically came back, usually partly and usually later, and
 * sometimes into a different warehouse. Reversing the despatch would rewrite it
 * as never having happened — and a customer who received twelve reels and sent
 * two back is not a customer who received ten. That is why this is its own
 * document with its own movement type.
 *
 * ## `disposition` decides where the stock goes, and it is not cosmetic
 *
 * Restocking puts saleable goods back on the shelf; scrapping writes them off.
 * The default is `restock`, which is the commonest case and the reversible one —
 * a mistake there is corrected by editing the draft, while a mistaken scrap is
 * corrected by a reversal.
 *
 * ## Create only
 *
 * There is no `load`. A draft is completed, and a posted return read, on
 * `/sales/sales-returns/:id`.
 */
@Component({
  selector: 'app-sales-return-form-modal',
  templateUrl: './sales-return-form-modal.html',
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
    provideFormStore<null, SalesReturnRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<ReturnModalData>(DIALOG_DATA);

        return fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          deliveryNoteId: fb.control<ObjectId | null>((data.noteId as ObjectId) ?? null),
          // Required by the server, and the point of the document — see the note.
          reason: fb.control('', Validators.required),
          disposition: fb.control<ReturnDisposition>('restock', Validators.required),

          itemId: fb.control<ObjectId | null>(null, Validators.required),
          quantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.001),
          ]),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        const body: SalesReturnPayload = {
          partnerId: v['partnerId'] as ObjectId,
          deliveryNoteId: (v['deliveryNoteId'] as ObjectId) || undefined,
          reason: String(v['reason'] ?? '').trim(),
          disposition: v['disposition'] as ReturnDisposition,
          lines: [
            {
              itemId: v['itemId'] as ObjectId,
              quantity: num(v['quantity'])!,
            },
          ],
        };

        return inject(SalesReturnsApi).create(body);
      },
      successToastKey: 'factory.salesReturns.saved',
      embedded: true,
    }),
  ],
})
export class SalesReturnFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, SalesReturnRow>;
  protected readonly form = this.store.form;
}
