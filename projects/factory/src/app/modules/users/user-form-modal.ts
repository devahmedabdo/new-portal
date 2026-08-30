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
} from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Option, SaControl, Select } from '@space-ui/ui';

import { LocalizedText, ObjectId } from '../../core/models/erp.models';
import { UsersApi } from './data-access/users.api';
import { erpRoleId, ErpUserPayload, ErpUserRow } from './data-access/users.models';

interface UserModalData {
  value: string;
}

interface UserFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  username: string;
  password: string;
  phone: string;
  roleId: ObjectId;
}

/**
 * Create or edit a factory user.
 *
 * The password field is CREATE-ONLY. On edit it is absent rather than optional,
 * because `PATCH /users/:id` strips a password silently and still returns 200 —
 * a field there would look like it worked while changing nothing. Rotating one
 * goes through `PATCH /users/:id/password`, which the list exposes as its own
 * action.
 *
 * `username` is lowercased before sending because the server stores it that
 * way; submitting the typed casing would just come back changed.
 *
 * `phone` is sent as `''` rather than `null` when cleared. The API folds `null`
 * into "not provided", so a null would leave the stored phone untouched — the
 * opposite of what clearing a field means.
 *
 * The role dropdown is fed by `GET /roles/lookup`, so it can only ever offer
 * ERP roles; a lab or platform role is not addressable from here at all.
 */
@Component({
  selector: 'app-user-form-modal',
  templateUrl: './user-form-modal.html',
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
    provideFormStore<ErpUserRow | null, ErpUserRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';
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
          phone: fb.control(''),
          roleId: fb.control<ObjectId | null>(null, Validators.required),
          isSystem: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<UserModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(UsersApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              username: row.username,
              password: '',
              phone: row.phone ?? '',
              roleId: erpRoleId(row),
              isSystem: !!row.isSystem,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              username: '',
              password: '',
              phone: '',
              roleId: null,
              isSystem: false,
            },
      submit: (value) => {
        const v = value as unknown as UserFormValue;
        const api = inject(UsersApi);
        const username = v.username.trim().toLowerCase();
        // `''` clears it; `null` would read as "leave unchanged".
        const phone = v.phone?.trim() ?? '';

        if (v.id) {
          return api.update(v.id, { name: v.name, username, phone, roleId: v.roleId });
        }

        const body: ErpUserPayload = {
          name: v.name,
          username,
          password: v.password,
          phone,
          roleId: v.roleId,
        };
        return api.create(body);
      },
      successToastKey: 'factory.users.saved',
      embedded: true,
    }),
  ],
})
export class UserFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ErpUserRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';

  /** System users are locked server-side; the modal renders them read-only. */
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
