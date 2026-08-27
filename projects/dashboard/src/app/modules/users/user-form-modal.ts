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
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Option, SaControl, Select } from '@space-ui/ui';

import { ObjectId } from '../../core/models/lis.models';
import { UsersApi } from './data-access/users.api';
import { UserPayload, UserRow, userRoleId } from './data-access/users.models';
import { LocalizedPipe } from '@space-core-translate';

interface UserModalData {
  value: string;
}

/**
 * Create / edit a user (API guide section 7.1).
 *
 * The password is required on create and optional on edit — a blank field
 * keeps the current one, and no endpoint ever returns it. System users
 * (`isSystem: true`) are locked server-side, so the form renders read-only.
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
    SaControl,
    Select,
    Option,
    LocalizedPipe
  ],
  providers: [
    provideFormStore<UserRow | null, UserRow>({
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
          // Required on create; blank on edit means "keep the current one".
          password: fb.control<string | null>(
            null,
            isNew ? [Validators.required, Validators.minLength(6)] : [Validators.minLength(6)],
          ),
          roleId: fb.control<ObjectId | null>(null, Validators.required),
          // Mirrors the loaded record's lock so the modal can render read-only.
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
              password: null,
              roleId: userRoleId(row),
              isSystem: !!row.isSystem,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              username: '',
              password: null,
              roleId: null,
              isSystem: false,
            },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: UserPayload['name'];
          username: string;
          password: string | null;
          roleId: ObjectId;
        };
        console.log('submitted')
        const api = inject(UsersApi);
        const body: UserPayload = {
          name: v.name,
          username: v.username,
          roleId: v.roleId,
        };
        // Only send a password when one was typed.
        if (v.password) body.password = v.password;
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.users.saved',
      embedded: true,
    }),
  ],
})
export class UserFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<UserRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';

  /** System users are locked server-side; the modal renders them read-only. */
  private readonly locked = signal(false);
  protected readonly editable = computed(() => !this.locked());

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Never surface the typed password in the change-stack popover. */
  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '••••••' : '—');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());

    // Once the record is in, a system user locks the whole form — the server
    // rejects the write anyway, so this only saves the round trip.
    effect(() => {
      if (this.store.status() !== 'loaded') return;
      if (!this.form.getRawValue().isSystem || this.locked()) return;
      this.locked.set(true);
      this.form.disable();
    });
  }
}
