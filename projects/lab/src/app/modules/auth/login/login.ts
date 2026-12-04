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
import { LangService, LocalizedPipe, LocalizedText } from '@space/core-translate';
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

  /**
   * Which laboratory, without asking when it is known:
   *  - a laboratory's own server names its one laboratory (`GET /auth/login-context`):
   *    the field is filled and hidden, and the screen shows the laboratory;
   *  - the desktop app on the cloud remembers the code this PC last signed in
   *    with: filled and hidden, with "a different laboratory?" to type another.
   * A browser on the cloud still asks — one address serves every laboratory.
   */
  protected readonly codeHidden = signal(false);
  protected readonly laboratory = signal<{ code: string; name: LocalizedText | string; logo: string | null } | null>(null);
  /** A branch copy of an online laboratory (D37): said above the form, with the same passwords as online. */
  protected readonly copy = signal<{ phase: string; writable: boolean } | null>(null);
  private offline = false;

  constructor() {
    // The old screen kept every field here — the password's key included. Gone.
    for (const key of ['password', 'username', 'rememberme']) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Storage refused: nothing kept to remove.
      }
    }
    const remembered = rememberedCode();
    if (remembered) this.form.controls['serviceCode'].setValue(remembered);

    this.api_s
      .get<LoginContext>('auth/login-context')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (context) => {
          if (context?.copy) this.copy.set(context.copy);
          if (context?.deployment === 'offline' && context.laboratory) {
            this.offline = true;
            this.laboratory.set(context.laboratory);
            this.form.controls['serviceCode'].setValue(context.laboratory.code);
            this.codeHidden.set(true);
          } else if (this.desktop && remembered) {
            this.codeHidden.set(true);
          }
        },
        // A server from before the route: as before, unless this PC remembers its code.
        error: () => this.codeHidden.set(this.desktop && !!remembered),
      });
  }
  currentYear = new Date().getFullYear();

  /** "A different laboratory?": the field again, empty. */
  protected otherLaboratory(): void {
    this.form.controls['serviceCode'].setValue('');
    this.codeHidden.set(false);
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
        next: () => {
          // The desktop app on the cloud: the next sign-in on this PC needs no code.
          if (this.desktop && !this.offline) rememberCode(serviceCode);
          void this.router.navigate(['/']);
        },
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

/** `GET /auth/login-context`: the cloud, or which laboratory this server is. */
interface LoginContext {
  deployment: 'cloud' | 'offline';
  laboratory?: { code: string; name: LocalizedText | string; logo: string | null } | null;
  /** On a branch copy (D37): what it is doing — `writable` while the branch works on it without the internet. */
  copy?: { phase: string; writable: boolean };
}

/** Where this PC keeps the code it last signed in with (the desktop app on the cloud). */
const REMEMBERED_CODE = 'space-lab-service-code';

function rememberedCode(): string {
  try {
    // The old screen's key, read once for a PC set up before.
    return (localStorage.getItem(REMEMBERED_CODE) ?? localStorage.getItem('serviceCode') ?? '').trim();
  } catch {
    return '';
  }
}

function rememberCode(code: string): void {
  try {
    localStorage.setItem(REMEMBERED_CODE, code.trim());
  } catch {
    // Storage refused: the field is asked again next time.
  }
}
