import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { COVERAGE_TYPES, CoverageType } from '../../../core/models/lis.enums';
import { LocalizedText, ObjectId } from '../../../core/models/lis.models';
import { InsuranceCompaniesApi } from '../data-access/accounting.api';
import {
  InsuranceCompanyPayload,
  InsuranceCompanyRow,
} from '../data-access/accounting.models';

interface CompanyModalData {
  value: string;
}

/**
 * Create / edit an insurance company (API guide section 6.3).
 *
 * `percentage` takes that share of the visit subtotal; `fixed` takes that
 * amount, capped at the subtotal. An optional price list makes the company's
 * visits price against its own rates.
 */
@Component({
  selector: 'app-insurance-company-form-modal',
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
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.insurance.add') : t('lis.insurance.edit')"
        size="md" variant="top">
        <sa-alert color="primary" class="mb-4">{{ t('lis.insurance.coverageHint') }}</sa-alert>

        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="name" class="sm:col-span-2" [required]="true"
            [label]="t('lis.insurance.fields.name')"></sa-control>

          <sa-control formControlName="code" [label]="t('lis.insurance.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>

          <sa-select formControlName="coverageType" [required]="true"
            [label]="t('lis.insurance.fields.coverageType')">
            @for (type of coverageTypes; track type) {
              <sa-option [value]="type" [label]="t('lis.discountType.' + type)"></sa-option>
            }
          </sa-select>

          <sa-control type="number" formControlName="coverageValue" [required]="true"
            [label]="t('lis.insurance.fields.coverageValue')"></sa-control>

          <sa-select #priceLists api="price-lists" formControlName="priceList"
            [label]="t('lis.insurance.fields.priceList')">
            @for (option of priceLists.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<InsuranceCompanyRow | null, InsuranceCompanyRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          // A company name is a proper noun — one string, like a patient's.
          name: fb.control('', Validators.required),
          // Optional: omitted, the backend generates `INS-00001`.
          code: fb.control(''),
          coverageType: fb.control<string>('percentage', Validators.required),
          coverageValue: fb.control<number>(0, [Validators.required, Validators.min(0)]),
          priceList: fb.control<ObjectId | null>(null),
        });
      },
      load: () => {
        const { value } = inject<CompanyModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(InsuranceCompaniesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              coverageType: row.coverageType,
              coverageValue: row.coverageValue,
              priceList: row.priceList ?? null,
            }
          : {
              id: null,
              name: '',
              code: '',
              coverageType: 'percentage',
              coverageValue: 0,
              priceList: null,
            },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: string;
          code: string;
          coverageType: CoverageType;
          coverageValue: number;
          priceList: ObjectId | null;
        };
        const api = inject(InsuranceCompaniesApi);
        const body: InsuranceCompanyPayload = {
          name: v.name,
          ...(v.code ? { code: v.code } : {}),
          coverageType: v.coverageType,
          coverageValue: v.coverageValue,
          priceList: v.priceList || null,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.insurance.saved',
      embedded: true,
    }),
  ],
})
export class InsuranceCompanyFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    InsuranceCompanyRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<CompanyModalData>(DIALOG_DATA).value === 'new';
  protected readonly coverageTypes = COVERAGE_TYPES;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
