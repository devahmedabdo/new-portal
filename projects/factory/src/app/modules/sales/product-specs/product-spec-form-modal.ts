import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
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
import { ProductSpecsApi } from '../data-access/sales.api';
import { ProductSpecPayload, ProductSpecRow } from '../data-access/sales.models';

/**
 * Open a specification — the customer, the product, and nothing else.
 *
 * ## Why this dialog is four fields
 *
 * A specification is a document two companies negotiate, and it does not arrive
 * whole. What is known when somebody opens one is **who it is for and what it is
 * about**: the customer and the item identify the version series, and the server
 * refuses a change to either after creation, so they are exactly the facts that
 * must be right at the start and can never be corrected later.
 *
 * Everything else arrives afterwards and out of order — a tolerance per
 * instrument as the lab agrees each one, the core diameter when somebody checks
 * the customer's mandrel, the packing note when the shipping clerk reads the
 * contract. Asking for all of it in one dialog asks somebody to invent the parts
 * they do not have yet, and invented tolerances are worse than absent ones
 * because the line will be trusted.
 *
 * So this saves a draft and opens the document. The tolerances, the physical
 * limits and the activation window live on the details page, where they can be
 * filled in over days.
 *
 * ## The widths are here because they are part of the ask
 *
 * "1000 and 1200 millimetre reels of this grade" is how the request arrives, in
 * the same sentence as the customer and the product. They are also the one
 * physical field that is routinely known before the lab is involved.
 */
@Component({
  selector: 'app-product-spec-form-modal',
  templateUrl: './product-spec-form-modal.html',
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
    provideFormStore<ProductSpecRow | null, ProductSpecRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          code: fb.control(''),
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          itemId: fb.control<ObjectId | null>(null, Validators.required),
          /** Millimetres, comma-separated. The server sorts and de-duplicates. */
          widths: fb.control(''),
        });
      },
      // Create only — editing one means reading it first, and that is the page.
      load: () => of(null),
      toForm: () => ({
        code: '',
        partnerId: null,
        itemId: null,
        widths: '',
      }),
      submit: (value) => {
        const v = value as Record<string, any>;

        const widths = String(v['widths'] ?? '')
          .split(/[,\s]+/)
          .map((piece: string) => Number(piece))
          .filter((width: number) => Number.isFinite(width) && width > 0);

        const body: ProductSpecPayload = {
          partnerId: v['partnerId'],
          itemId: v['itemId'],
          widths,
          // No lines: a specification with an invented tolerance is worse than
          // one with none, because the line will be trusted.
          lines: [],
        };

        const code = String(v['code'] ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(ProductSpecsApi).create(body);
      },
      successToastKey: 'factory.productSpecs.saved',
      embedded: true,
    }),
  ],
})
export class ProductSpecFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ProductSpecRow | null,
    unknown
  >;
  protected readonly form = this.store.form;

  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    /*
     * `FormStore` closes the host dialog itself, carrying the saved record out,
     * so this only navigates. Calling `close()` here as well would win the race
     * and hand the list a bare `true` instead of the row.
     */
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        const row = saved as ProductSpecRow | undefined;
        // Straight into the document: nobody opens a specification to look at
        // its customer, and the tolerances are the whole point of the record.
        if (row?._id) {
          void this.router.navigate(['/sales/product-specs', row._id]);
        }
      });
  }
}
