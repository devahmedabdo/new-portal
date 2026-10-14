import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select } from '@space/ui';
import { HasPermDirective } from '@space/core-permissions';

import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { TestCategoriesApi } from '../data-access/test-catalog.api';
import {
  TestCategoryPayload,
  TestCategoryRow,
  categoryParentId,
} from '../data-access/test-catalog.models';

interface CategoryModalData {
  value: string;
}

/**
 * Create / edit a test category (API guide section 5.2). `code` is uppercased
 * server-side. `order` is where the category prints on a report —
 * Haematology before Urinalysis — lowest first.
 */
@Component({
  selector: 'app-category-form-modal',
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
    HasPermDirective,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.categories.add') : t('lis.categories.edit')"
        size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="name" [required]="true" class="sm:col-span-2"
            [label]="t('lis.categories.fields.name')"></sa-control>

          <sa-control formControlName="code"
            [label]="t('lis.categories.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>

          <sa-control type="number" formControlName="order" [min]="0" [show_spinner]="true"
            [label]="t('lis.categories.fields.order')"
            [hint]="t('lis.categories.fields.orderHint')"></sa-control>

          <!--
            Only the categories that may BE a parent: the scoped lookup drops
            the ones already under another, because the catalogue is two levels
            and the server refuses a third.

            A category that HAS children is refused as a child too, which no
            picker can express; the server says so and the form shows it.
          -->
          <sa-select #parents api="test-categories-top" formControlName="parent" [show_search]="true"
            [server_search]="true" class="sm:col-span-2"
            [label]="t('lis.categories.fields.parent')"
            [hint]="t('lis.categories.fields.parentHint')">
            <sa-option [value]="null" [label]="t('lis.categories.fields.noParent')"></sa-option>
            @for (option of parents.data(); track option._id) {
              @if (option._id !== form.get('id')?.value) {
                <sa-option [value]="option._id" [label]="option.label"></sa-option>
              }
            }
          </sa-select>

          <!--
            The tax its tests are billed under when a test names none. Empty
            inherits: the parent category, then the lab's default. Active codes
            only — the server refuses an inactive one.
          -->
          <sa-select *appHasPerm="PERM.taxCodesView" #taxCodes api="tax-codes" formControlName="taxCode"
            class="sm:col-span-2" data-category-tax-code
            [label]="t('lis.taxes.fields.taxCode')"
            [hint]="t('lis.taxes.categoryHint')">
            <sa-option [value]="null" [label]="t('lis.taxes.inherit')"></sa-option>
            @for (option of taxCodes.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<TestCategoryRow | null, TestCategoryRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          // Optional: omitted, the backend generates `TC-00001`.
          code: fb.control(''),
          order: fb.control<number>(0, Validators.min(0)),
          parent: fb.control<ObjectId | null>(null),
          taxCode: fb.control<ObjectId | null>(null),
        });
      },
      load: () => {
        const { value } = inject<CategoryModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TestCategoriesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              order: row.order ?? 0,
              // Populated on read, a bare id on write.
              parent: categoryParentId(row),
              taxCode: row.taxCode ?? null,
            }
          : { id: null, name: '', code: '', order: 0, parent: null, taxCode: null },
      submit: (value) => {
        const v = value as { id: ObjectId | null } & TestCategoryPayload;
        const api = inject(TestCategoriesApi);
        const body: TestCategoryPayload = {
          name: v.name.trim(),
          ...(v.code ? { code: v.code } : {}),
          order: Number(v.order) || 0,
          // Always sent, so clearing it puts the category back at the top.
          parent: v.parent || null,
          // Cleared, its tests inherit again. `''` is what clears — the API drops
          // a null from the body as "not sent", which would keep the old code.
          taxCode: v.taxCode || '',
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.categories.saved',
      embedded: true,
    }),
  ],
})
export class CategoryFormModal {
  protected readonly PERM = PERM;
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TestCategoryRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<CategoryModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
