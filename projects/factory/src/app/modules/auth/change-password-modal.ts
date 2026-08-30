import { DialogRef } from '@angular/cdk/dialog';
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

import { AuthService } from '../../core/auth/auth.service';

/**
 * Change the signed-in user's own password (`PATCH /auth/change-password`).
 *
 * No permission gates it — rotating your own password is not a privilege a role
 * grants — but the current password is required.
 *
 * The server revokes EVERY session on success, including the one that made the
 * call, so `AuthService.changePassword` ends in a forced logout. The alert says
 * so up front rather than letting the sudden redirect look like a crash. This
 * is also the intended way to replace the password the first-boot seed printed.
 */
@Component({
  selector: 'app-change-password-modal',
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
      <sa-modal-shell [title]="t('auth.changePassword')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="warning">{{ t('auth.changePasswordNote') }}</sa-alert>

          <sa-control
            type="password"
            formControlName="oldPassword"
            autocomplete="current-password"
            [required]="true"
            [label]="t('auth.currentPassword')"
            [appFormFieldRegister]="form.get('oldPassword')"
            [displayWith]="passwordDisplay"
          ></sa-control>

          <sa-control
            type="password"
            formControlName="newPassword"
            autocomplete="new-password"
            [required]="true"
            [label]="t('auth.newPassword')"
            [hint]="t('auth.newPasswordHint')"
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
          oldPassword: ['', Validators.required],
          newPassword: ['', [Validators.required, Validators.minLength(8)]],
        }),
      submit: (value) => {
        const v = value as { oldPassword: string; newPassword: string };
        // 204 No Content — map to a value so the store sees a completed save.
        return inject(AuthService).changePassword(v).pipe(map(() => null));
      },
      successToastKey: 'auth.passwordChanged',
      embedded: true,
    }),
  ],
})
export class ChangePasswordModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '******' : '-');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
