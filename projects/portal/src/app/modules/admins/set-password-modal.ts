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
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, SaControl } from '@space/ui';

import { ObjectId } from '../../core/models/admin.models';
import { AdminsApi } from './data-access/admins.api';

export interface SetPasswordData {
  adminId: ObjectId;
  username: string;
}

/**
 * Set another operator's password (`PATCH /admins/:id/password`).
 *
 * Separate from the edit form because the generic update path deliberately drops
 * passwords: sending one there would store it unhashed and skip the session
 * invalidation this endpoint performs.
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
      <sa-modal-shell [title]="t('portal.admins.setPassword')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="warning">
            {{ t('portal.admins.setPasswordHint', { username: data.username }) }}
          </sa-alert>

          <sa-control
            type="password"
            formControlName="newPassword"
            autocomplete="new-password"
            [required]="true"
            [label]="t('portal.admins.fields.newPassword')"
            [hint]="t('portal.admins.fields.passwordHint')"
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
        const { adminId } = inject<SetPasswordData>(DIALOG_DATA);
        // 204 No Content - map to a value so the store sees a completed save.
        return inject(AdminsApi)
          .setPassword(adminId, newPassword)
          .pipe(map(() => null));
      },
      successToastKey: 'portal.admins.passwordSet',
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
