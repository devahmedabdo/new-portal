import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, SaControl, Selection } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TemplateCategoriesApi } from '../data-access/catalogue-templates.api';
import {
  TemplateCategoryPayload,
  TemplateCategoryRow,
} from '../data-access/catalogue-templates.models';

interface CategoryModalData {
  value: string;
}

interface CategoryFormValue {
  id: ObjectId | null;
  name: string;
  code: string;
  order: number | null;
  isActive: boolean;
}

/**
 * Create or edit a template discipline.
 *
 * `code` is REQUIRED and, unlike everywhere on the tenant side, never generated:
 * it is the template's stable identity across environments and the join key the
 * shipped data files use. It stays editable after creation because a template
 * code is not a login identifier — but changing one on a category the shipped
 * data references will orphan that reference, so it is worth being sure.
 *
 * `order` is where the discipline prints on a lab's report, and travels with
 * the import.
 */
@Component({
  selector: 'app-template-category-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Alert,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="
          isNew ? t('portal.catalogue.categories.add') : t('portal.catalogue.categories.edit')
        "
        size="md"
        variant="top"
      >
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-control
            formControlName="name"
            [required]="true"
            [label]="t('portal.catalogue.fields.name')"
          ></sa-control>

          <div class="grid gap-4 sm:grid-cols-2">
            <sa-control
              formControlName="code"
              autocomplete="off"
              [required]="true"
              [label]="t('portal.catalogue.fields.code')"
              [hint]="t('portal.catalogue.fields.codeHint')"
            ></sa-control>

            <sa-control
              type="number"
              formControlName="order"
              [min]="0"
              [label]="t('portal.catalogue.categories.fields.order')"
              [hint]="t('portal.catalogue.categories.fields.orderHint')"
            ></sa-control>
          </div>

          <div class="rounded-lg border border-edge p-3">
            <sa-selection type="switch" formControlName="isActive">
              <span class="text-sm text-ink">{{ t('portal.catalogue.fields.isActive') }}</span>
            </sa-selection>
            <!--
              Inactive keeps the discipline out of the import picker without
              deleting it. Labs that already took it are unaffected.
            -->
            <p class="mt-1 text-xs text-ink-secondary">
              {{ t('portal.catalogue.fields.isActiveHint') }}
            </p>
          </div>

          @if (!isNew) {
            <!-- The import is a copy: edits here never reach a lab that already took it. -->
            <sa-alert color="neutral">{{ t('portal.catalogue.editNote') }}</sa-alert>
          }
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<TemplateCategoryRow | null, TemplateCategoryRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          code: fb.control('', [
            Validators.required,
            Validators.pattern(/^[A-Za-z0-9_-]+$/),
          ]),
          order: fb.control<number | null>(0, Validators.min(0)),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<CategoryModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TemplateCategoriesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              order: row.order ?? 0,
              isActive: row.isActive !== false,
            }
          : {
              id: null,
              name: '',
              code: '',
              order: 0,
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as CategoryFormValue;
        const api = inject(TemplateCategoriesApi);
        const body: TemplateCategoryPayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          order: Number(v.order) || 0,
          isActive: v.isActive,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.catalogue.categories.saved',
      embedded: true,
    }),
  ],
})
export class TemplateCategoryFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TemplateCategoryRow | null,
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
