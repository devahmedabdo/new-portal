import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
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
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { TaxCodesApi } from '../data-access/tax-code.api';
import {
  TaxCodeAppliesTo,
  TaxCodePayload,
  TaxCodeRow,
} from '../data-access/tax-code.models';

interface TaxCodeModalData {
  value: string;
}

/**
 * Create or edit a tax code.
 *
 * ## Four fields, and no fifth
 *
 * A rate, a name, a side and a switch. No formula, no conditions, no
 * place-of-supply rule: this catalogue records the rate the factory has
 * decided, and a screen that offered to *derive* one would be promising legal
 * logic nobody here can test.
 *
 * ## Zero is a value, not a blank
 *
 * `rate` is a required control whose valid range starts at `0`, and it is
 * seeded as `0` rather than `null`. An export is zero-rated, which is not the
 * same as exempt and not the same as a taxable sale nobody taxed — a form that
 * treated `0` as "nothing entered" would make two of those three unsayable.
 *
 * ## Editing the rate re-prices nothing
 *
 * Said out loud on the form, because it is the first thing anybody wonders
 * here. Every invoice snapshots `taxRate` when it is written, so raising 14% to
 * 15% changes what the next invoice charges and leaves every invoice already
 * raised saying exactly what was billed.
 */
@Component({
  selector: 'app-tax-code-form-modal',
  templateUrl: './tax-code-form-modal.html',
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
    StatusChanger,
  ],
  providers: [
    provideFormStore<TaxCodeRow | null, TaxCodeRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          // A nested group with its own `formGroupName` in the template: a
          // dotted `formControlName="name.ar"` compiles and then throws while
          // rendering, which kills the whole modal.
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          // Seeded 0, floor 0 — zero-rated is a real answer, and `null` here
          // would make it indistinguishable from an empty field.
          rate: fb.control<number>(0, [
            Validators.required,
            Validators.min(0),
            Validators.max(100),
          ]),
          appliesTo: fb.control<TaxCodeAppliesTo>('both'),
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
              name: row.name,
              // `?? 0` and not `|| 0`: they agree here, but the first says the
              // zero is being kept rather than replaced.
              rate: row.rate ?? 0,
              appliesTo: row.appliesTo ?? 'both',
              isActive: row.isActive !== false,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              rate: 0,
              appliesTo: 'both' as TaxCodeAppliesTo,
              isActive: true,
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(TaxCodesApi);

        const body: TaxCodePayload = {
          name: v.name,
          // `Number()`, because a numeric `sa-control` still hands back the
          // string the user typed — and `"0"` is truthy where `0` is not, so a
          // `||` fallback anywhere near this would be a live bug.
          rate: Number(v.rate ?? 0),
          appliesTo: v.appliesTo || 'both',
          isActive: Boolean(v.isActive),
          notes: String(v.notes ?? '').trim(),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.taxCodes.saved',
      embedded: true,
    }),
  ],
})
export class TaxCodeFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TaxCodeRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<TaxCodeModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
