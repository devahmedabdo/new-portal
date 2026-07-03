import { HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';

export const ApiInterceptor: HttpInterceptorFn = (req, next) => {
  // const token = window.localStorage.getItem('token');
  // const service = inject(AuthService);
  const token = inject(AuthService).token() ;
  const router = inject(Router) ;
  // const token = window.localStorage.getItem('token');
// console.log(token)
  if (token) {
    const clonedRequest = token
      ? req.clone({
          setHeaders: {
            Authorization: `Bearer ${token}`,
            'Accept-Language':  localStorage.getItem('lang') || 'ar'
          },
        })
      : req;
    return next(clonedRequest).pipe(
      catchError((error: any, caught: any): Observable<HttpEvent<any>> => {
        if (error.status === 401 || error.status === 403) {
          router.navigateByUrl('/auth/login')
        }
        return throwError(() => error);
      })
    );
  }
  return next(req);
};
