import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { Alert, Btn, SaControl } from '@space-ui/ui';

import { AuthService } from '../../../core/auth/auth.service';
import { Brand } from '../../../core/layout/components/brand/brand';

/**
 * Step two: set a new password using the token from the emailed link.
 *
 * The legacy screen compared the two password fields by binding the first one
 * into the second's `pattern` attribute, so any regex metacharacter in a
 * password broke the check. This uses a real cross-field validator.
 */
@Component({
  selector: 'app-reset-password',
  templateUrl: './reset-password.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, RouterLink, SaControl, Btn, Alert, Brand],
})
export class ResetPassword {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly token = this.route.snapshot.queryParamMap.get('token') ?? '';

  protected readonly loading = signal(false);
  protected readonly done = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  /** No token means the link was hand-typed or truncated. */
  protected readonly tokenMissing = !this.token;

  protected readonly form = this.fb.group(
    {
      email: this.fb.control('', [Validators.required, Validators.email]),
      password: this.fb.control('', [Validators.required, Validators.minLength(8)]),
      password_confirmation: this.fb.control('', Validators.required),
    },
    { validators: matchPasswords },
  );

  protected submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    const { email, password, password_confirmation } = this.form.getRawValue();

    this.auth
      .resetPassword({ token: this.token, email, password, password_confirmation })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loading.set(false);
          this.done.set(true);
          setTimeout(() => void this.router.navigate(['/auth/login']), 2000);
        },
        error: (error: unknown) => {
          this.loading.set(false);
          this.errorMessage.set(
            (error instanceof ApiError && error.message) ||
              this.transloco.translate('auth.resetFailed'),
          );
        },
      });
  }
}

/** Cross-field equality, reported on the group so either field can show it. */
function matchPasswords(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirmation = group.get('password_confirmation')?.value;
  return password && confirmation && password !== confirmation ? { passwordMismatch: true } : null;
}
