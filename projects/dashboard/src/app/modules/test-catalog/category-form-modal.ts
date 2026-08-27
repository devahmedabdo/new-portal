import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl } from '@space-ui/ui';

import { ObjectId } from '../../core/models/lis.models';
import { TestCategoriesApi } from './data-access/test-catalog.api';
import { TestCategoryPayload, TestCategoryRow } from './data-access/test-catalog.models';

interface CategoryModalData {
  value: string;
}

/**
 * Create / edit a test category (API guide section 5.2). `code` is uppercased
 * server-side, and `color` is validated as `#RRGGBB`.
 */
@Component({
  selector: 'app-category-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.categories.add') : t('lis.categories.edit')"
        size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <div formGroupName="name" class="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <sa-control formControlName="ar" [required]="true"
              [label]="t('lis.categories.fields.nameAr')"></sa-control>
            <sa-control formControlName="en" [required]="true"
              [label]="t('lis.categories.fields.nameEn')"></sa-control>
          </div>

          <sa-control formControlName="code"
            [label]="t('lis.categories.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>

          <sa-control formControlName="color" [label]="t('lis.categories.fields.color')"
            [hint]="t('lis.categories.fields.colorHint')" [placeholder]="'#1e3a5f'"></sa-control>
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
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          // Optional: omitted, the backend generates `TC-00001`.
          code: fb.control(''),
          color: fb.control<string | null>(null, Validators.pattern(/^#[0-9a-fA-F]{6}$/)),
        });
      },
      load: () => {
        const { value } = inject<CategoryModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TestCategoriesApi).get(value);
      },
      toForm: (row) =>
        row
          ? { id: row._id, name: row.name, code: row.code, color: row.color ?? null }
          : { id: null, name: { ar: '', en: '' }, code: '', color: null },
      submit: (value) => {
        const v = value as { id: ObjectId | null } & TestCategoryPayload;
        const api = inject(TestCategoriesApi);
        const body: TestCategoryPayload = {
          name: v.name,
          ...(v.code ? { code: v.code } : {}),
          color: v.color || null,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.categories.saved',
      embedded: true,
    }),
  ],
})
export class CategoryFormModal {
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
