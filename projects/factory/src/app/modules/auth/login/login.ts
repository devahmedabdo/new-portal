import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { LangService } from '@space-core-translate';
import { Alert, Btn, SaControl } from '@space-ui/ui';

import { AuthService } from '../../../core/auth/auth.service';
import { Brand } from '../../../core/layout/components/brand/brand';

/**
 * Factory sign-in.
 *
 * Two fields only: there is no `serviceCode`, unlike the lab API — one factory,
 * one installation, nothing to scope the credentials to.
 *
 * The server returns the same 403 for an unknown username and a wrong password,
 * so the screen shows whatever message it sends rather than guessing which half
 * was wrong. This is also the only rate-limited route in the ERP, so a 429 is a
 * real outcome here and not an edge case — its message is surfaced the same way.
 */
@Component({
  selector: 'app-login',
  templateUrl: './login.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, Btn, SaControl, Alert, Brand],
})
export class Login {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly lang = inject(LangService);
  protected readonly currentYear = new Date().getFullYear();

  protected readonly form = this.fb.group({
    username: this.fb.control('', Validators.required),
    password: this.fb.control('', Validators.required),
  });

  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  /** A 429 is worth its own copy: waiting, not re-typing, is the fix. */
  protected readonly throttled = signal(false);

  protected submit(): void {
    if (this.form.invalid || this.loading()) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    this.throttled.set(false);

    this.auth
      .login(this.form.getRawValue())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => void this.router.navigate(['/']),
        error: (error: unknown) => {
          this.loading.set(false);
          const status = error instanceof ApiError ? error.status : 0;
          this.throttled.set(status === 429);
          this.errorMessage.set(
            status === 429
              ? String(this.transloco.translate('auth.tooManyAttempts'))
              : error instanceof ApiError
                ? error.message
                : null,
          );
        },
      });
  }
}
