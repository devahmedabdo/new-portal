import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl, Selection } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { ExpenseCategoriesApi } from '../data-access/accounting.api';
import { ExpenseCategoryPayload, ExpenseCategoryRow } from '../data-access/accounting.models';

interface CategoryModalData {
  value: string;
}

/**
 * Create / edit an expense category (API guide section 6.5).
 *
 * Retiring one (`isActive: false`) takes it out of the picker for new expenses
 * while every expense already filed under it keeps its heading.
 */
@Component({
  selector: 'app-expense-category-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Selection],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.expenseCategories.add') : t('lis.expenseCategories.edit')"
        size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="name" [required]="true" class="sm:col-span-2"
            [label]="t('lis.expenseCategories.fields.name')"></sa-control>

          <sa-control formControlName="code" [label]="t('lis.expenseCategories.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>

          <div class="flex items-end pb-2">
            <sa-selection type="switch" formControlName="isActive">
              {{ t('lis.expenseCategories.fields.isActive') }}
            </sa-selection>
          </div>

          <sa-control type="textarea" [rows]="2" formControlName="description" class="sm:col-span-2"
            [label]="t('lis.expenseCategories.fields.description')"></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<ExpenseCategoryRow | null, ExpenseCategoryRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          // Optional: omitted, the backend generates `EXC-00001`.
          code: fb.control(''),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<CategoryModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ExpenseCategoriesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              description: row.description ?? '',
              isActive: row.isActive !== false,
            }
          : { id: null, name: '', code: '', description: '', isActive: true },
      submit: (value) => {
        const v = value as { id: ObjectId | null; name: string; code: string; description: string; isActive: boolean };
        const api = inject(ExpenseCategoriesApi);
        const body: ExpenseCategoryPayload = {
          name: v.name.trim(),
          ...(v.code.trim() ? { code: v.code.trim() } : {}),
          description: v.description.trim() || null,
          isActive: v.isActive,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.expenseCategories.saved',
      embedded: true,
    }),
  ],
})
export class ExpenseCategoryFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ExpenseCategoryRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<CategoryModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => this.dialogRef.close(saved));
  }
}
