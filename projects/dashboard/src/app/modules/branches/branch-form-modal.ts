import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl, Selection } from '@space-ui/ui';

import { LocalizedText, ObjectId } from '../../core/models/lis.models';
import { BranchesApi } from './data-access/branches.api';
import { BranchPayload, BranchRow } from './data-access/branches.models';

interface BranchModalData {
  value: string;
}

interface BranchFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  phone: string;
  address: string;
  isDefault: boolean;
}

/**
 * Create / edit a branch (API guide section 7.4).
 *
 * `code` stays editable on update — unlike a tenant's code it is a human label,
 * not a login identifier, so changing it locks nobody out.
 *
 * `isDefault` is offered on create only. Once a branch exists, promoting it is
 * the dedicated `set-default` action on the list, which also clears whichever
 * branch held the flag before; sending the flag through a plain update would
 * leave two defaults.
 */
@Component({
  selector: 'app-branch-form-modal',
  templateUrl: './branch-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
  ],
  providers: [
    provideFormStore<BranchRow | null, BranchRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          // Optional: omitted, the backend generates `BR-00001`.
          code: fb.control(''),
          phone: fb.control(''),
          address: fb.control(''),
          isDefault: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<BranchModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(BranchesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              phone: row.phone ?? '',
              address: row.address ?? '',
              isDefault: !!row.isDefault,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              code: '',
              phone: '',
              address: '',
              isDefault: false,
            },
      submit: (value) => {
        const v = value as unknown as BranchFormValue;
        const api = inject(BranchesApi);

        // Blank optionals are dropped rather than sent as "", which would store
        // an empty value and read back as "set to nothing".
        const body: BranchPayload = {
          name: v.name,
          ...(v.code ? { code: v.code.trim().toUpperCase() } : {}),
          ...(v.phone ? { phone: v.phone } : {}),
          ...(v.address ? { address: v.address } : {}),
        };

        return v.id
          ? api.update(v.id, body)
          : api.create({ ...body, isDefault: v.isDefault });
      },
      successToastKey: 'lis.branches.saved',
      embedded: true,
    }),
  ],
})
export class BranchFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<BranchRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<BranchModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));
  }
}
