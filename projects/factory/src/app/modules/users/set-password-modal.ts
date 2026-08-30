import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { map } from 'rxjs';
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
import { Alert, SaControl } from '@space-ui/ui';

import { ObjectId } from '../../core/models/erp.models';
import { UsersApi } from './data-access/users.api';

export interface SetPasswordData {
  userId: ObjectId;
  username: string;
}

/**
 * Reset another user's password (`PATCH /users/:id/password`).
 *
 * Separate from the edit form because the generic update path deliberately
 * drops passwords: sending one there would skip hashing and the session
 * invalidation this endpoint performs, and would report success anyway.
 *
 * It needs `erp_users:update` and, unlike the self-service route, no old
 * password — which is exactly why it is a deliberate, separately-labelled
 * action rather than a field on a form somebody edits for other reasons.
 */
@Component({
  selector: 'app-set-password-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    FormFieldRegisterDirective,
    SaControl,
    Alert,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('factory.users.setPassword')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="warning">
            {{ t('factory.users.setPasswordHint', { username: data.username }) }}
          </sa-alert>

          <sa-control
            type="password"
            formControlName="newPassword"
            autocomplete="new-password"
            [required]="true"
            [label]="t('factory.users.fields.newPassword')"
            [hint]="t('factory.users.fields.passwordHint')"
            [appFormFieldRegister]="form.get('newPassword')"
            [displayWith]="passwordDisplay"
          ></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<null, unknown>({
      form: () =>
        inject(NonNullableFormBuilder).group({
          newPassword: ['', [Validators.required, Validators.minLength(8)]],
        }),
      submit: (value) => {
        const { newPassword } = value as { newPassword: string };
        const { userId } = inject<SetPasswordData>(DIALOG_DATA);
        // 204 No Content — map to a value so the store sees a completed save.
        return inject(UsersApi)
          .setPassword(userId, newPassword)
          .pipe(map(() => null));
      },
      successToastKey: 'factory.users.passwordSet',
      embedded: true,
    }),
  ],
})
export class SetPasswordModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;
  protected readonly data = inject<SetPasswordData>(DIALOG_DATA);

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '******' : '-');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
