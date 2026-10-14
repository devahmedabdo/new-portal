import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { LangService } from '@space/core-translate';
import { applyServerErrors } from '@space/ui-form';
import { Alert, Btn, SaControl } from '@space/ui';

import { AuthService } from '../../../core/auth/auth.service';
import { Brand } from '../../../core/layout/components/brand/brand';

/**
 * Operator sign-in.
 *
 * Two fields only: an admin principal is global, so there is no service code to
 * scope the login to (that is the tenant dashboard's concern). The server returns
 * the same 403 for a wrong username and a wrong password, so the screen shows
 * whatever message it sends rather than guessing which half was wrong.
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
  private readonly destroyRef = inject(DestroyRef);

  protected readonly lang = inject(LangService);
  protected readonly currentYear = new Date().getFullYear();

  protected readonly form = this.fb.group({
    username: this.fb.control('', Validators.required),
    password: this.fb.control('', Validators.required),
  });

  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected submit(): void {
    if (this.form.invalid || this.loading()) {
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
          // A 422 lands under its field; the banner keeps only what names none.
          if (error instanceof ApiValidationError) {
            applyServerErrors(this.form, error);
            this.errorMessage.set((this.form.errors?.['server'] as string | undefined) ?? null);
            return;
          }
          this.errorMessage.set(error instanceof ApiError ? error.message : null);
        },
      });
  }
}
