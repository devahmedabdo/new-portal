import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { TestPicker } from '../../visits/test-picker/test-picker';
import { TestGroupsApi } from '../data-access/test-catalog.api';
import { TestGroupPayload, TestGroupRow } from '../data-access/test-catalog.models';

interface GroupModalData {
  /** `'new'` or a group id. */
  value: string;
}

/**
 * Create / edit a test group — the laboratory's own bundle of tests.
 *
 * The tests are picked in the SAME picker a visit uses (`app-test-picker`), so
 * what a group is made of is chosen exactly the way it will later be added:
 * search, category chips, a basket of what is in. The group holds ids; the API
 * reads them back through the catalogue, so a test deleted since simply stops
 * being part of the group.
 *
 * `code` is generated server-side when left blank (`TG-00001`). There is no
 * price here on purpose: a group is a shortcut, and its tests are priced from
 * the price list like any other.
 */
@Component({
  selector: 'app-group-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    TestPicker,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.groups.add') : t('lis.groups.edit')"
        size="xl" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4">
          <div class="grid gap-4 sm:grid-cols-3">
            <sa-control formControlName="name" [required]="true" class="sm:col-span-2"
              [label]="t('lis.groups.fields.name')"
              [placeholder]="t('lis.groups.fields.namePlaceholder')"></sa-control>

            <sa-control formControlName="code"
              [label]="t('lis.groups.fields.code')"
              [hint]="t('lis.common.codeGenerated')"></sa-control>

            <sa-control type="number" formControlName="order" [min]="0" class="sm:col-span-1"
              [label]="t('lis.groups.fields.order')"
              [hint]="t('lis.groups.fields.orderHint')"></sa-control>
          </div>

          <!-- The same picker a visit uses: what the group is made of is chosen as it is later added. -->
          <div class="grid gap-2">
            <span class="text-sm font-medium text-ink">{{ t('lis.groups.fields.tests') }}</span>
            <app-test-picker [control]="testsControl"></app-test-picker>
          </div>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<TestGroupRow | null, TestGroupRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          // Optional: omitted, the backend generates `TG-00001`.
          code: fb.control(''),
          // At least one — the server refuses a group that adds nothing.
          tests: fb.control<ObjectId[]>([], [Validators.required, Validators.minLength(1)]),
          order: fb.control<number>(0, Validators.min(0)),
        });
      },
      load: () => {
        const { value } = inject<GroupModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TestGroupsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              // Populated on read; the form holds the ids the save sends back.
              tests: (row.tests ?? []).map((test) => test._id),
              order: row.order ?? 0,
            }
          : { id: null, name: '', code: '', tests: [], order: 0 },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: string;
          code: string;
          tests: ObjectId[];
          order: number;
        };
        const api = inject(TestGroupsApi);
        const body: TestGroupPayload = {
          name: v.name.trim(),
          ...(v.code ? { code: v.code } : {}),
          tests: v.tests ?? [],
          order: Number(v.order) || 0,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.groups.saved',
      embedded: true,
    }),
  ],
})
export class GroupFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<TestGroupRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<GroupModalData>(DIALOG_DATA).value === 'new';

  /** The picker writes this control directly, as it does on a visit. */
  protected readonly testsControl = this.form.get('tests') as AbstractControl<ObjectId[] | null>;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.dialogRef.close(true));
  }
}
