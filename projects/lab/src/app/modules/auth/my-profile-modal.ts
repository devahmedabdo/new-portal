import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl } from '@space/ui';

import { AuthService } from '../../core/auth/auth.service';
import { LoginResponse } from '../../core/auth/auth.models';

type Profile = LoginResponse['user'];

/**
 * Your own name (`PATCH /auth/profile`), from the header's menu — in Arabic and
 * English, as the header and the records you sign show it. Read fresh from the
 * server, not from the session the login left.
 *
 * The username and the role are not here, on purpose: the username is half of
 * signing in, and the role is all of what this login may do — both are an
 * administrator's, on the Users screen. The note under the fields says so.
 */
@Component({
  selector: 'app-my-profile-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('auth.myProfile')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <!-- A nested group: formControlName takes one name, never "name.ar" (CLAUDE.md). -->
          <div formGroupName="name" class="grid gap-4 sm:grid-cols-2">
            <sa-control formControlName="ar" [required]="true" [label]="t('auth.nameAr')" data-name-ar></sa-control>
            <sa-control formControlName="en" [required]="true" [label]="t('auth.nameEn')" data-name-en></sa-control>
          </div>
          <p class="text-xs text-ink-secondary">{{ t('auth.myProfileNote') }}</p>
        </form>
        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<Profile, Profile>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
        });
      },
      load: () => inject(AuthService).profile(),
      toForm: (profile) => ({ name: { ar: profile?.name?.ar ?? '', en: profile?.name?.en ?? '' } }),
      submit: (value) => {
        const v = value as unknown as { name: { ar: string; en: string } };
        return inject(AuthService).updateOwnProfile({ name: { ar: v.name.ar.trim(), en: v.name.en.trim() } });
      },
      successToastKey: 'auth.profileSaved',
      embedded: true,
    }),
  ],
})
export class MyProfileModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<Profile, Profile>;
  protected readonly form = this.store.form;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.dialogRef.close(true));
  }
}
