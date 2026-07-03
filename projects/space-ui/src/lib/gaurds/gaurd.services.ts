import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
// import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  console.log('authGuard', auth.token())
  const isAuth  = !!auth.token()
  if(!isAuth){
    router.navigateByUrl('auth/login');
  }
  return isAuth; // return boolean or Observable<boolean>
};
// export const RegisterGuard: CanActivateFn = () => {
//   const auth = inject(AuthService);
//   const router = inject(Router);
//   console.log('authGuard', auth.token())
//   const isRegister  = !!auth.register()
//   if(!isRegister){
//     router.navigateByUrl('auth/login');
//   }
//   return isRegister; // return boolean or Observable<boolean>
// };
// import { inject } from '@angular/core';
// import { CanActivateFn, Router } from '@angular/router';

// export const dashboardGuard: CanActivateFn = (route, state) => {
//   const router = inject(Router);
//   const token = window.localStorage.getItem('token');
//   let unAuth = ['login', 'reset_password'];
//   if (token) {
//     if (unAuth.includes(route.routeConfig?.path!)) {
//       router.navigateByUrl(`/dashboard`);
//       return false;
//     }
//     return true;
//   } else {
//     if (unAuth.includes(route.routeConfig?.path!)) {
//       return true;
//     }
//     router.navigateByUrl(`/login`);
//     return false;
//   }
// };
