import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  DisplayWith,
  Form,
  FormFieldRegisterDirective,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select } from '@space/ui';

import { LocalizedText, ObjectId } from '../../core/models/admin.models';
import { AdminsApi } from './data-access/admins.api';
import { adminRoleId, AdminUserPayload, AdminUserRow } from './data-access/admins.models';

interface AdminModalData {
  value: string;
}

interface AdminFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  username: string;
  password: string;
  roleId: ObjectId;
}

/**
 * Create or edit a platform operator.
 *
 * The password field is create-only. On edit it is absent rather than optional,
 * because the generic update path drops passwords server-side (it would skip
 * hashing and session invalidation) - rotating one goes through
 * `PATCH /admins/:id/password`, which the list exposes as its own action.
 *
 * The role dropdown is fed by `GET /admin-roles/lookup`, so it can only ever
 * offer platform roles. A tenant role is not addressable from here at all.
 */
@Component({
  selector: 'app-admin-form-modal',
  templateUrl: './admin-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    FormFieldRegisterDirective,
    SaControl,
    Select,
    Option,
  ],
  providers: [
    provideFormStore<AdminUserRow | null, AdminUserRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const isNew = inject<AdminModalData>(DIALOG_DATA).value === 'new';
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          username: fb.control('', [Validators.required, Validators.minLength(3)]),
          // Create-only: on edit the field is not rendered and stays empty.
          password: fb.control(
            '',
            isNew ? [Validators.required, Validators.minLength(8)] : [],
          ),
          roleId: fb.control<ObjectId | null>(null, Validators.required),
          isSystem: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<AdminModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(AdminsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              username: row.username,
              password: '',
              roleId: adminRoleId(row),
              isSystem: !!row.isSystem,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              username: '',
              password: '',
              roleId: null,
              isSystem: false,
            },
      submit: (value) => {
        const v = value as unknown as AdminFormValue;
        const api = inject(AdminsApi);

        if (v.id) {
          return api.update(v.id, {
            name: v.name,
            username: v.username.trim().toLowerCase(),
            roleId: v.roleId,
          });
        }

        const body: AdminUserPayload = {
          name: v.name,
          username: v.username.trim().toLowerCase(),
          password: v.password,
          roleId: v.roleId,
        };
        return api.create(body);
      },
      successToastKey: 'portal.admins.saved',
      embedded: true,
    }),
  ],
})
export class AdminFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<AdminUserRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<AdminModalData>(DIALOG_DATA).value === 'new';

  /** System operators are locked server-side; the modal renders them read-only. */
  private readonly locked = signal(false);
  protected readonly editable = computed(() => !this.locked());

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Never surface the typed password in the change-stack popover. */
  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '******' : '-');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      if (!this.form.getRawValue()['isSystem'] || this.locked()) return;
      this.locked.set(true);
      this.form.disable();
    });
  }
}
