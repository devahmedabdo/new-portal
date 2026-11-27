import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { ApiError } from '@space/core-http';
import { Observable, Subject, catchError, switchMap, take, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { PATIENT_CALL } from './patient-call';

/**
 * Attaches the bearer token and runs the refresh-on-401 retry from the API
 * guide's recommended client flow (section 2):
 *
 *   1. send `Authorization: Bearer <access_token>`
 *   2. on 401, call `POST /auth/refresh` ONCE, replace BOTH tokens, retry
 *   3. if the server REFUSES the refresh, clear the session and go to login
 *
 * Refresh tokens rotate, so two concurrent 401s must not both refresh — the
 * second would send an already-consumed token and get a 403. The first 401
 * takes the gate; everyone else waits for its outcome and retries with the
 * new token, or fails with the same error.
 *
 * ## Only a refusal ends the session
 *
 * A refresh the server never answered — the connection dropped, the
 * laboratory's own server restarting, a 502 from the proxy — says nothing
 * about the session, and logging out over it threw everybody back to the login
 * screen whenever the network blinked. The request fails, the session stays,
 * and the next request tries again. See `refreshEndsSession()`.
 */

/** Endpoints that must never trigger a refresh (they ARE the auth flow). */
const AUTH_PATHS = ['auth/login', 'auth/refresh', 'auth/logout'];

/**
 * Whether a failed `POST /auth/refresh` means the session is over: the server
 * answered and refused the token (expired, revoked, already rotated — 403;
 * not a refresh token — 400). Anything else is the server not answering.
 *
 * The refresh goes through the whole interceptor chain, so by the time it
 * fails here `errorInterceptor` has already turned the HttpErrorResponse into
 * an `ApiError` — both carry the status, and both are read.
 */
export function refreshEndsSession(error: unknown): boolean {
  const status = error instanceof HttpErrorResponse || error instanceof ApiError ? error.status : undefined;
  return status === 400 || status === 401 || status === 403;
}

type RefreshOutcome = { token: string } | { error: unknown };

let refreshing = false;
const outcome$ = new Subject<RefreshOutcome>();

export const authTokenInterceptor: HttpInterceptorFn = (req, next) => {
  // A patient's request carries the patient's own token, or none (`PATIENT_CALL`).
  if (req.context.get(PATIENT_CALL)) return next(req);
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
    // A refresh is already in flight — wait for it, then retry or fail with it.
    return outcome$.pipe(
      take(1),
      switchMap((outcome) =>
        'token' in outcome ? next(withToken(req, outcome.token)) : throwError(() => outcome.error),
      ),
    );
  }

  refreshing = true;

  return auth.refresh().pipe(
    // Only the refresh itself is caught here. The retried request's own error
    // (a 403 for a missing permission, a 500) is that request's, and must not
    // end the session.
    catchError((error: unknown) => {
      refreshing = false;
      outcome$.next({ error });
      if (refreshEndsSession(error)) auth.forceLogout();
      return throwError(() => error);
    }),
    switchMap((response) => {
      refreshing = false;
      outcome$.next({ token: response.access_token });
      return next(withToken(req, response.access_token));
    }),
  );
}
