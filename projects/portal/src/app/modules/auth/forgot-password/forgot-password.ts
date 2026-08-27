import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, SaControl } from '@space-ui/ui';

import { AuthService } from '../../../core/auth/auth.service';
import { Brand } from '../../../core/layout/components/brand/brand';

/**
 * Step one of the password reset: ask for the address to send the link to.
 *
 * The confirmation deliberately does not say whether the address matched an
 * account — the API answers `{ success: boolean }`, but echoing that back turns
 * the form into an account-enumeration oracle.
 */
@Component({
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, RouterLink, SaControl, Btn, Alert, Brand],
})
export class ForgotPassword {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  protected readonly sent = signal(false);

  protected readonly form = this.fb.group({
    email: this.fb.control('', [Validators.required, Validators.email]),
  });

  protected submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);

    this.auth
      .requestPasswordReset(this.form.getRawValue())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Same outcome either way, on purpose.
        next: () => {
          this.loading.set(false);
          this.sent.set(true);
        },
        error: () => {
          this.loading.set(false);
          this.sent.set(true);
        },
      });
  }
}
