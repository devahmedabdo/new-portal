import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  ToastService,
  // AppTranslateService,
  Loading,
  SaControl,
  Selection,
} from '@space-ui/ui';
import { Btn } from '@space-ui/ui';
import { AuthService } from '../../../core/auth/auth.service';
import { Logo } from '../../../core/layout/components/logo/logo';
import {
  FormGroup,
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { LangService, LocalizedPipe } from '@space-core-translate';
import { ApiService } from '../../../core/services/api.service';
import { ApiError } from '@space-core-http';

@Component({
  selector: 'app-login',
  imports: [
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
          this.errorMessage.set(
            error instanceof ApiError ? error.message : 'auth.loginFailed',
          );
        },
      });
  }
}
