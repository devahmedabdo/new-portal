import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space-core-http';
import { applyServerErrors } from '@space-ui/form';
import { Alert, Btn, Card, SaControl, ToastService, Tone } from '@space-ui/ui';

import { AuthService } from '../../core/auth/auth.service';

/**
 * The signed-in user's own account (`/profile`).
 *
 * Two forms rather than one, because they are two different operations on the
 * server — `auth/profile` and `auth/password` — and a failed password change
 * should not roll back a name the user already saved. They submit and report
 * independently for that reason.
 *
 * There is no permission gate: everyone has an account, and this only ever
 * reads and writes the caller's own.
 */
@Component({
  selector: 'app-profile-page',
  templateUrl: './profile-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, Card, SaControl, Btn, Alert, Tone],
})
export class ProfilePage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly savingDetails = signal(false);
  protected readonly savingPassword = signal(false);
  protected readonly detailsError = signal<string | null>(null);
  protected readonly passwordError = signal<string | null>(null);

  protected readonly user = this.auth.user;

  protected readonly avatarUrl = computed(() => this.user()?.profile ?? null);

  /** Initials stand in for a missing avatar rather than a generic silhouette. */
  protected readonly initials = computed(() => {
    const name = this.user()?.name?.trim() || '';
    const [first = '', second = ''] = name.split(/\s+/);
    return (first.charAt(0) + second.charAt(0)).toUpperCase() || '؟';
  });

  protected readonly details = this.fb.group({
    name: this.fb.control('', Validators.required),
    username: this.fb.control(''),
    email: this.fb.control('', [Validators.required, Validators.email]),
  });

  protected readonly password = this.fb.group(
    {
      current_password: this.fb.control('', Validators.required),
      password: this.fb.control('', [Validators.required, Validators.minLength(8)]),
      password_confirmation: this.fb.control('', Validators.required),
    },
    { validators: passwordsMatch },
  );

  constructor() {
    // Seed from what the session already holds so the form is filled on the
    // first paint, then correct it from the server — `auth/profile` is the
    // authority, and a stale session should not be what the user edits.
    this.patch();

    this.auth
      .profile()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.patch() });
  }

  protected submitDetails(): void {
    if (this.savingDetails()) return;
    if (this.details.invalid) {
      this.details.markAllAsTouched();
      return;
    }

    this.savingDetails.set(true);
    this.detailsError.set(null);

    this.auth
      .updateProfile(this.details.getRawValue())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.savingDetails.set(false);
          this.details.markAsPristine();
          this.toaster.show({
            message: this.transloco.translate('hd.profile.saved'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: (error: unknown) => {
          this.savingDetails.set(false);
          this.report(error, this.details, this.detailsError);
        },
      });
  }

  protected submitPassword(): void {
    if (this.savingPassword()) return;
    if (this.password.invalid) {
      this.password.markAllAsTouched();
      return;
    }

    this.savingPassword.set(true);
    this.passwordError.set(null);

    this.auth
      .changePassword(this.password.getRawValue())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.savingPassword.set(false);
          // Nothing here is worth keeping on screen once it has been accepted.
          this.password.reset();
          this.toaster.show({
            message: this.transloco.translate('hd.profile.passwordChanged'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: (error: unknown) => {
          this.savingPassword.set(false);
          this.report(error, this.password, this.passwordError);
        },
      });
  }

  private patch(): void {
    const user = this.user();
    if (!user) return;

    this.details.patchValue(
      {
        name: user.name ?? '',
        username: user.username ?? '',
        email: user.email ?? '',
      },
      // The user may already be typing when the server answers; refilling the
      // form is fine, marking it dirty on their behalf is not.
      { emitEvent: false },
    );
    this.details.markAsPristine();
  }

  /** 422s land on the fields; anything else is a sentence above the form. */
  private report(
    error: unknown,
    form: typeof this.details | typeof this.password,
    slot: { set: (value: string | null) => void },
  ): void {
    if (error instanceof ApiValidationError) {
      applyServerErrors(form, error);
      const formLevel = form.errors?.['server'];
      slot.set(typeof formLevel === 'string' ? formLevel : null);
      return;
    }

    if (error instanceof ApiError) slot.set(error.message);
  }
}

/** The confirmation has to match, and says so on itself rather than on the group. */
function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirmation = group.get('password_confirmation')?.value;
  if (!password || !confirmation || password === confirmation) return null;
  return { passwordMismatch: true };
}
