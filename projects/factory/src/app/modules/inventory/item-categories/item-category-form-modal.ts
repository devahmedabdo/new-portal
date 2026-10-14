import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ItemCategoriesApi } from '../data-access/inventory.api';
import { ItemCategoryPayload, ItemCategoryRow } from '../data-access/inventory.models';

interface CategoryModalData {
  value: string;
}

interface CategoryFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  description: string;
  isActive: boolean;
}

/**
 * Create or edit an item category.
 *
 * `isActive` is the softer alternative to deleting: turning it off drops the
 * category out of the item form picker while every item that already has it
 * keeps it. Worth knowing before switching it off — an INACTIVE category cannot
 * be chosen for a new item, so the server rejects it with
 * `The selected record is inactive and cannot be used`.
 *
 * `code` is optional; leaving it blank has the server generate `IC-00001`. It
 * is sent omitted rather than empty so that generation actually happens.
 */
@Component({
  selector: 'app-item-category-form-modal',
  templateUrl: './item-category-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    StatusChanger,
  ],
  providers: [
    provideFormStore<ItemCategoryRow | null, ItemCategoryRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<CategoryModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ItemCategoriesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as CategoryFormValue;
        const api = inject(ItemCategoriesApi);

        const body: ItemCategoryPayload = {
          name: v.name,
          // `''` clears it; `null` would read as "leave unchanged".
          description: v.description?.trim() ?? '',
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.itemCategories.saved',
      embedded: true,
    }),
  ],
})
export class ItemCategoryFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ItemCategoryRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<CategoryModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
