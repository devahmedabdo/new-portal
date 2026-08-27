import { FormsModule, NgForm } from '@angular/forms';
import { Component, DestroyRef, inject, signal } from '@angular/core'; 
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router'; 
import { LocalizedPipe } from '@space-core-translate';
import { Btn, SaControl } from '@space-ui/ui';
import { Logo } from '../../../core/layout/components/logo/logo';

@Component({
  selector: 'app-register',
  imports: [FormsModule, SaControl, Btn, Logo, FormsModule, LocalizedPipe],
  templateUrl: './register.html',
  styleUrl: './register.scss'
})
export class Register {
  // api_s = inject(ApiService)
  // auth_s = inject(AuthService)
  // toast_s = inject(ToastService)
  // router = inject(Router)
  // app_translate_s = inject(AppTranslateService)


  currentYear = new Date().getFullYear();

  // loading: Loading = {
  //   form: signal(false)
  // }
  private destroyRef = inject(DestroyRef);
  register(form: NgForm) {
    // this.loading.form!.set(true);
    // this.api_s.fetch_observable('license/register', 'post', form.value).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
    //   next: (res) => {
    //     this.loading.form!.set(false);
    //     this.auth_s.register.set(res)
    //     this.router.navigateByUrl('auth/login');
    //     // console.log('Registration successful', res);
    //     // Handle successful registration, e.g., redirect to login or show a success message
    //   },
    //   error: (err) => {
    //     this.loading.form!.set(false);
    //     this.toast_s.show(err.error.message, 'error', 5000, { ar: 'خطأ فى التسجيل', en: 'Registration Error' },);
    //   }
    // })
  }
}
