import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Option, SaControl, Select, StatusChanger } from '@space-ui/ui';
import { of } from 'rxjs';

import { Id } from '../../../core/models/hd.models';
import { UsersApi } from '../data-access/settings.api';
import { RecordStatus, UserPayload, UserRow } from '../data-access/settings.models';

interface UserModalData {
  /** `'new'`, or the row being edited. */
  value: 'new' | UserRow;
}

/**
 * Create / edit a portal user.
 *
 * Password is required on create and optional on edit — the API treats an
 * absent `password` as "leave it alone", so sending an empty string would
 * silently blank it.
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
    StatusChanger,
  ],
  providers: [
    provideFormStore<UserRow | null, UserRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';

        return fb.group({
          name: fb.control('', Validators.required),
          username: fb.control('', Validators.required),
          email: fb.control('', [Validators.required, Validators.email]),
          password: fb.control(
            '',
            isNew ? [Validators.required, Validators.minLength(8)] : [Validators.minLength(8)],
          ),
          role_id: fb.control<Id | null>(null, Validators.required),
          status: fb.control<RecordStatus>(1),
        });
      },
      load: () => {
        const { value } = inject<UserModalData>(DIALOG_DATA);
        return of(value === 'new' ? null : value);
      },
      toForm: (row) => ({
        name: row?.name ?? '',
        username: row?.username ?? '',
        email: row?.email ?? '',
        password: '',
        role_id: row?.role_id ?? row?.role?.id ?? null,
        status: row ? (row.status ?? 1) : 1,
      }),
      submit: (value) => {
        const v = value as {
          name: string;
          username: string;
          email: string;
          password: string;
          role_id: Id | null;
          status: RecordStatus;
        };
        const { value: target } = inject<UserModalData>(DIALOG_DATA);
        const api = inject(UsersApi);

        const body: UserPayload = {
          name: v.name,
          username: v.username,
          email: v.email,
          role_id: v.role_id,
          status: v.status,
          // Omitted entirely when left blank on an edit.
          ...(v.password ? { password: v.password } : {}),
        };

        return target === 'new' ? api.create(body) : api.update(target.uuid, body);
      },
      successToastKey: 'hd.settings.users.saved',
      embedded: true,
    }),
  ],
})
export class UserFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<UserRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}
