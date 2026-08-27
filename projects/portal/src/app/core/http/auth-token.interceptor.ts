import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { AuthService } from '../auth/auth.service';

/**
 * Attaches the bearer token.
 *
 * There is no refresh-and-retry here, because this API has no refresh token:
 * `POST auth/refresh` re-reads the current user with the token you already
 * hold, so a 401 cannot be recovered from. `error.interceptor.ts` ends the
 * session instead.
 *
 * The auth calls themselves are skipped. The legacy client tested
 * `url.includes('login')`, which would silently strip the token from any
 * future path containing that word — matched on the path segment instead.
 */
const ANONYMOUS_PATHS = ['auth/login', 'auth/forgot-password'];

export const authTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token();

  const anonymous = ANONYMOUS_PATHS.some((path) => new URL(req.url, location.origin).pathname.endsWith(path));
  if (!token || anonymous) return next(req);

  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
