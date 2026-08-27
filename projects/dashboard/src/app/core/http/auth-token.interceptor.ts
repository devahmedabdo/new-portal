import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { BehaviorSubject, Observable, catchError, filter, switchMap, take, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';

/**
 * Attaches the bearer token and runs the refresh-on-401 retry from the API
 * guide's recommended client flow (section 2):
 *
 *   1. send `Authorization: Bearer <access_token>`
 *   2. on 401, call `POST /auth/refresh` ONCE, replace BOTH tokens, retry
 *   3. if the refresh also fails, clear the session and go to login
 *
 * Refresh tokens rotate, so two concurrent 401s must not both refresh — the
 * second would send an already-consumed token and get a 403. The first 401
 * takes the gate; everyone else waits on `refreshed$` and retries with the
 * new token.
 */

/** Endpoints that must never trigger a refresh (they ARE the auth flow). */
const AUTH_PATHS = ['auth/login', 'auth/refresh', 'auth/logout'];

let refreshing = false;
const refreshed$ = new BehaviorSubject<string | null>(null);

export const authTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  const isAuthCall = AUTH_PATHS.some((path) => req.url.includes(path));
  const token = auth.token();
  const authorized = token ? withToken(req, token) : req;

  return next(authorized).pipe(
    catchError((error: unknown) => {
      const is401 = error instanceof HttpErrorResponse && error.status === 401;
      if (!is401 || isAuthCall || !auth.refreshToken()) {
        return throwError(() => error);
      }
      return retryAfterRefresh(req, next, auth);
    }),
  );
};

function withToken(req: HttpRequest<unknown>, token: string): HttpRequest<unknown> {
  return req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
}

function retryAfterRefresh(
  req: HttpRequest<unknown>,
  next: HttpHandlerFn,
  auth: AuthService,
): Observable<HttpEvent<unknown>> {
  if (refreshing) {
    // A refresh is already in flight — wait for the new token, then retry.
    return refreshed$.pipe(
      filter((token): token is string => token !== null),
      take(1),
      switchMap((token) => next(withToken(req, token))),
    );
  }

  refreshing = true;
  refreshed$.next(null);

  return auth.refresh().pipe(
    switchMap((response) => {
      refreshing = false;
      refreshed$.next(response.access_token);
      return next(withToken(req, response.access_token));
    }),
    catchError((error: unknown) => {
      refreshing = false;
      // Refresh failed (expired, revoked, or reused) — the session is over.
      auth.forceLogout();
      return throwError(() => error);
    }),
  );
}
