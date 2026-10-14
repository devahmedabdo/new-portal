import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, SaControl, StatusChanger } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { CurrenciesApi } from '../data-access/currency.api';
import { CurrencyPayload, CurrencyRow } from '../data-access/currency.models';

interface CurrencyModalData {
  value: string;
}

interface CurrencyFormValue {
  id: ObjectId | null;
  code: string;
  name: string;
  nameAr: string;
  symbol: string;
  decimals: number | string;
  isActive: boolean;
  notes: string;
}

/**
 * Create or edit a currency.
 *
 * ## `code` is READ-ONLY on an edit
 *
 * It is the currency's identity. Every exchange-rate row stores the **code**,
 * not an id — which is what makes a rate readable on its own and storable the
 * moment a provider answers. The cost of that choice is exactly this: renaming
 * `USD` would orphan all of them silently, so the API omits it from PATCH and
 * the control is read-only rather than hidden.
 *
 * ## `isBaseCurrency` is not on this form at all
 *
 * Moving it does not re-denominate history; it silently redefines what every
 * past number meant, and a trial balance still balances afterwards. A change
 * that consequential must not be reachable by editing a symbol, so it lives on
 * the list as its own action with its own confirmation — the same call that
 * keeps `branchIds` off the user profile form.
 *
 * ## `decimals` is stored because it is not universal
 *
 * Most currencies take 2, the dinar takes 3, the yen takes 0. Rounding a yen
 * figure to two places invents a fraction of a currency that has none.
 */
@Component({
  selector: 'app-currency-form-modal',
  templateUrl: './currency-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<CurrencyRow | null, CurrencyRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control('', [
            Validators.required,
            // ISO 4217 is exactly three letters. Enforced here as well as on
            // the server, so the user is told before the round trip.
            Validators.pattern(/^[A-Za-z]{3}$/),
          ]),
          name: fb.control('', Validators.required),
          nameAr: fb.control('', Validators.required),
          symbol: fb.control(''),
          decimals: fb.control<number | string>(2, [
            Validators.min(0),
            Validators.max(6),
          ]),
          isActive: fb.control(true),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<CurrencyModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(CurrenciesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              nameAr: row.nameAr,
              symbol: row.symbol ?? '',
              decimals: row.decimals,
              isActive: row.isActive,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: '',
              nameAr: '',
              symbol: '',
              decimals: 2,
              isActive: true,
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as CurrencyFormValue;
        const api = inject(CurrenciesApi);

        const body: CurrencyPayload = {
          name: v.name.trim(),
          nameAr: v.nameAr.trim(),
          decimals: Number(v.decimals),
          isActive: v.isActive,
        };
        if (v.symbol?.trim()) body.symbol = v.symbol.trim();
        if (v.notes?.trim()) body.notes = v.notes.trim();

        // `code` is the identity, and the server omits it from PATCH.
        if (v.id) return api.update(v.id, body);
        return api.create({ ...body, code: v.code.trim().toUpperCase() });
      },
      successToastKey: 'factory.currencies.saved',
      embedded: true,
    }),
  ],
})
export class CurrencyFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    CurrencyRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<CurrencyModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
