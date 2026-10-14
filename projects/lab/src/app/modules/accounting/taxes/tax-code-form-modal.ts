import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { map, of, startWith } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select, Selection } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { TaxCodesApi } from '../data-access/accounting.api';
import { TAX_KINDS, TaxCodePayload, TaxCodeRow, TaxKind } from '../data-access/accounting.models';

interface TaxCodeModalData {
  value: string;
}

interface TaxCodeFormValue {
  id: ObjectId | null;
  code: string;
  name: { ar: string; en: string };
  rate: number | null;
  kind: TaxKind;
  isActive: boolean;
  notes: string;
}

/**
 * Create / edit a tax code (API guide section 6.6).
 *
 * A `zero` or `exempt` code bills nothing and the server refuses any rate but 0
 * on one, so the rate is pinned to 0 and read-only the moment either is picked
 * — the choice is made on the kind, where it means something, not by typing a 0.
 *
 * Changing a rate re-prices nothing already issued: every invoice line keeps the
 * rate it was billed at. Retiring a code (`isActive: false`) takes it out of
 * every picker while the invoices that used it keep it; delete is refused while
 * a test, a category or the lab default still names it.
 */
@Component({
  selector: 'app-tax-code-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option, Selection],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.taxes.add') : t('lis.taxes.edit')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <div formGroupName="name" class="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <sa-control formControlName="ar" [required]="true" [label]="t('lis.taxes.fields.nameAr')"></sa-control>
            <sa-control formControlName="en" [required]="true" [label]="t('lis.taxes.fields.nameEn')"></sa-control>
          </div>

          <sa-control formControlName="code" [required]="true" data-tax-code-code
            [label]="t('lis.taxes.fields.code')"
            [hint]="t('lis.taxes.fields.codeHint')"></sa-control>

          <sa-select formControlName="kind" [required]="true" data-tax-code-kind
            [label]="t('lis.taxes.fields.kind')"
            [hint]="t('lis.taxes.kindHint.' + kind())">
            @for (option of kinds; track option) {
              <sa-option [value]="option" [label]="t('lis.taxes.kind.' + option)"></sa-option>
            }
          </sa-select>

          <sa-control type="number" formControlName="rate" [min]="0" [max]="100" [required]="true"
            [readonly]="kind() !== 'standard'" data-tax-code-rate
            [label]="t('lis.taxes.fields.rate')"
            [hint]="t('lis.taxes.fields.rateHint')"></sa-control>

          <div class="flex items-end pb-2">
            <sa-selection type="switch" formControlName="isActive">
              {{ t('lis.taxes.fields.isActive') }}
            </sa-selection>
          </div>

          <sa-control type="textarea" [rows]="2" formControlName="notes" class="sm:col-span-2"
            [label]="t('lis.taxes.fields.notes')"></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<TaxCodeRow | null, TaxCodeRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control('', [Validators.required, Validators.maxLength(20)]),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          rate: fb.control<number | null>(14, [Validators.required, Validators.min(0), Validators.max(100)]),
          kind: fb.control<TaxKind>('standard', Validators.required),
          isActive: fb.control(true),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<TaxCodeModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TaxCodesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: { ar: row.name?.ar ?? '', en: row.name?.en ?? '' },
              rate: row.rate ?? 0,
              kind: row.kind ?? 'standard',
              isActive: row.status !== 'inactive',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              rate: 14,
              kind: 'standard' as TaxKind,
              isActive: true,
              notes: '',
            },
      submit: (value) => {
        const v = value as TaxCodeFormValue;
        const api = inject(TaxCodesApi);
        const body: TaxCodePayload = {
          code: v.code.trim().toUpperCase(),
          name: { ar: v.name.ar.trim(), en: v.name.en.trim() },
          // Only a standard code carries a rate; the server refuses any other.
          rate: v.kind === 'standard' ? Number(v.rate) || 0 : 0,
          kind: v.kind,
          isActive: v.isActive,
          notes: v.notes.trim(),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.taxes.saved',
      embedded: true,
    }),
  ],
})
export class TaxCodeFormModal {
  protected readonly kinds = TAX_KINDS;
  protected readonly store = inject(FormStoreProvider) as FormStore<TaxCodeRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TaxCodeModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly kind = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => (this.form.getRawValue().kind ?? 'standard') as TaxKind),
    ),
    { initialValue: 'standard' as TaxKind },
  );

  constructor() {
    // A zero-rated or exempt code bills nothing: its rate is 0, not a choice.
    this.form
      .get('kind')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((kind: TaxKind) => {
        if (kind !== 'standard') this.form.get('rate')?.setValue(0);
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => this.dialogRef.close(saved));
  }
}
