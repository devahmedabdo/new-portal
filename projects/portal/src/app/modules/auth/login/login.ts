import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { Alert, Btn, SaControl } from '@space-ui/ui';

import { AuthService } from '../../../core/auth/auth.service';
import { Brand } from '../../../core/layout/components/brand/brand';

/**
 * Sign in.
 *
 * The legacy screen was one component holding four states (sign in, request
 * reset, sent-confirmation, set new password) switched by two fields and a
 * query param. They are separate routes here, so each is addressable, and the
 * "remember me" checkbox is gone — it persisted the user's plaintext password
 * to localStorage.
 */
@Component({
  selector: 'app-login',
  templateUrl: './login.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, RouterLink, SaControl, Btn, Alert, Brand],
})
export class Login {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly year = new Date().getFullYear();
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly form = this.fb.group({
    username: this.fb.control('', Validators.required),
    password: this.fb.control('', Validators.required),
  });

  protected submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    this.auth
      .login(this.form.getRawValue())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => void this.router.navigate(['/']),
        error: (error: unknown) => {
          this.loading.set(false);
          // The API's own message is already Arabic; fall back to our copy when
          // it sends none (a network failure, say).
          this.errorMessage.set(
            (error instanceof ApiError && error.message) ||
              this.transloco.translate('auth.loginFailed'),
          );
        },
      });
  }
}
