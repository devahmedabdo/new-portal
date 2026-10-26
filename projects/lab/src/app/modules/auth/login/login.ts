import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  Alert,
  ToastService,
  // AppTranslateService,
  Loading,
  SaControl,
  Selection,
} from '@space/ui';
import { applyServerErrors } from '@space/ui-form';
import { Btn } from '@space/ui';
import { AuthService } from '../../../core/auth/auth.service';
import { DesktopService } from '../../../core/desktop/desktop';
import { Logo } from '../../../core/layout/components/logo/logo';
import {
  FormGroup,
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { ApiService } from '../../../core/services/api.service';
import { ApiError, ApiValidationError } from '@space/core-http';

@Component({
  selector: 'app-login',
  imports: [
    Alert,
    Btn,
    SaControl,
    Selection,
    Logo,
    LocalizedPipe,
    ReactiveFormsModule,
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  api_s = inject(ApiService);
  router = inject(Router);
  toast_s = inject(ToastService);
  lang_s = inject(LangService);
  private destroyRef = inject(DestroyRef);
  auth_s = inject(AuthService);
  /** In the desktop app's window: the way to This PC without signing in. */
  protected readonly desktop = inject(DesktopService).present;

  // loading = signal(false);
  constructor() {
    // this.check()
  }
  currentYear = new Date().getFullYear();

  login_data: any = {
    serviceCode: localStorage.getItem('serviceCode') || '',
    username: localStorage.getItem('username') || '',
    password: localStorage.getItem('password') || '',
    rememberme: false,
  };
  cacheLoginData() {
    console.log('saving');
    Object.keys(this.form.value).forEach((key: any) => {
      localStorage.setItem(key, this.login_data[key]);
    });
  }
  show(t: any = 'success') {}
  check() {
    this.api_s
      .get('license/check', 'get')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          console.log(' successful', res);
          // this.auth_s.register.set(res);
          // Handle successful registration, e.g., redirect to login or show a success message
        },
        error: (err) => {
          this.router.navigateByUrl('auth/register');
        },
      });
  }
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly form: FormGroup<any> = this.fb.group({
    serviceCode: this.fb.control('', [Validators.required]),
    username: this.fb.control('', [Validators.required]),
    password: this.fb.control('', [Validators.required]),
    rememberme: false,
  });

  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  login() {
    if (this.form.invalid || this.loading()) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    // Only the three credential fields go to the server — `rememberme` is a
    // UI-only control and is not part of the login schema.
    const { serviceCode, username, password } = this.form.getRawValue();
    this.auth_s
      .login({ serviceCode, username, password })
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
          this.errorMessage.set(
            error instanceof ApiError
              ? error.message
              : this.lang_s.lang() === 'ar'
                ? 'تعذّر تسجيل الدخول، حاول مرة أخرى.'
                : 'Sign-in failed. Please try again.',
          );
        },
      });
  }
}
