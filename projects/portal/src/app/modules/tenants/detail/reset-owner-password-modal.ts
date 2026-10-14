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

import { OBJECT_ID_PATTERN, ObjectId } from '../../../core/models/admin.models';
import { TenantsApi } from '../data-access/tenants.api';

export interface ResetOwnerPasswordData {
  tenantId: ObjectId;
  /** Pre-filled when the caller knows the user (e.g. straight after provisioning). */
  userId?: ObjectId;
}

/**
 * Set a password for one user inside a tenant — the break-glass path for when a
 * lab's administrator is locked out.
 *
 * The user id is typed in rather than picked from a list because the admin API
 * exposes no endpoint that enumerates a tenant's users: `GET /tenants/:id/stats`
 * returns counts only, and the owner's id appears exactly once, in the response
 * to `POST /tenants/provision`. Until the API grows a `GET /tenants/:id/users`,
 * the operator supplies it.
 */
@Component({
  selector: 'app-reset-owner-password-modal',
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
      <sa-modal-shell [title]="t('portal.tenants.resetOwner.title')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="warning">{{ t('portal.tenants.resetOwner.hint') }}</sa-alert>

          <sa-control
            formControlName="userId"
            autocomplete="off"
            [required]="true"
            [label]="t('portal.tenants.resetOwner.userId')"
            [hint]="t('portal.tenants.resetOwner.userIdHint')"
          ></sa-control>

          <sa-control
            type="password"
            formControlName="newPassword"
            autocomplete="new-password"
            [required]="true"
            [label]="t('portal.tenants.resetOwner.newPassword')"
            [hint]="t('portal.tenants.resetOwner.newPasswordHint')"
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
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const { userId } = inject<ResetOwnerPasswordData>(DIALOG_DATA);
        return fb.group({
          userId: fb.control(userId ?? '', [
            Validators.required,
            Validators.pattern(OBJECT_ID_PATTERN),
          ]),
          newPassword: fb.control('', [Validators.required, Validators.minLength(8)]),
        });
      },
      submit: (value) => {
        const v = value as { userId: string; newPassword: string };
        const { tenantId } = inject<ResetOwnerPasswordData>(DIALOG_DATA);
        // 204 No Content — map to a value so the store sees a completed save.
        return inject(TenantsApi)
          .resetOwnerPassword(tenantId, { userId: v.userId, newPassword: v.newPassword })
          .pipe(map(() => null));
      },
      successToastKey: 'portal.tenants.resetOwner.done',
      embedded: true,
    }),
  ],
})
export class ResetOwnerPasswordModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '••••••' : '—');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
