import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { ApiError, ApiForbiddenError, ApiUnauthorizedError, ApiValidationError } from '@space/core-http';

import { FORM_SUBMIT } from './form-submit.token';

/**
 * Unwraps the ERP's error envelope into the typed errors the rest of the app
 * catches:
 *
 *   400/401/403/404  { success: false, message }
 *   422              { success: false, message, errors: { "name.ar": "required" } }
 *   429              { success: false, message }   <- login only, rate limited
 *
 * `message` arrives already translated into the `x-lang` language, so it is
 * shown verbatim rather than being re-keyed through transloco.
 *
 * What is NOT toasted:
 *
 *  - 401 — `authTokenInterceptor` refreshes and retries, and only a failed
 *    refresh reaches the user (as a redirect to login).
 *  - a 422 on a FORM SUBMIT — the form renders those errors against the
 *    offending fields, and a toast would say the same thing twice. A 422 on
 *    anything else IS toasted: the ERP answers every business-rule refusal with
 *    one, and a row action has no form to render it. See `FORM_SUBMIT`.
 *  - GET — a failed read is the list's or page's own empty/error state.
 *  - the login and refresh calls — the sign-in screen shows the message in its
 *    own alert, and the ERP returns 403 `Invalid credentials` there rather than
 *    the permission 403. Toasting it too would say the same thing twice.
 *
 * Note the two 403s differ only by message: `Invalid credentials` on a login or
 * password change keeps the user on the form, while `You do not have
 * permission…` means the role is short a code and refreshing will not help.
 */

/** The sign-in flow renders its own errors — see the note above. */
const SELF_REPORTING_PATHS = ['auth/login', 'auth/refresh'];

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toaster = inject(ToastService);
  const transloco = inject(TranslocoService);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) return throwError(() => error);

      const body = error.error as
        | { success?: boolean; message?: string; errors?: Record<string, string> }
        | string
        | null;
      const payload = typeof body === 'string' ? null : body;
      const message =
        payload?.message?.trim() ||
        String(transloco.translate(error.status === 0 ? 'errors.network' : 'common.error'));

      const apiError = toTypedError(error.status, message, payload?.errors);

      const silent =
        error.status === 401 ||
        (error.status === 422 && req.context.get(FORM_SUBMIT)) ||
        req.method === 'GET' ||
        SELF_REPORTING_PATHS.some((path) => req.url.includes(path));

      if (!silent) {
        toaster.show({ message, icon: 'circle-error', type: 'error' });
      }

      return throwError(() => apiError);
    }),
  );
};

function toTypedError(
  status: number,
  message: string,
  errors?: Record<string, string>,
): ApiError {
  switch (status) {
    case 401:
      return new ApiUnauthorizedError(message);
    case 403:
      return new ApiForbiddenError(message);
    case 422:
      // The API keys `errors` by field path with a single message each; the
      // shared form mapper expects a list per field.
      return new ApiValidationError(message, expand(errors));
    default:
      return new ApiError(message, status);
  }
}

function expand(errors: Record<string, string> | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [field, message] of Object.entries(errors ?? {})) {
    out[field] = Array.isArray(message) ? message : [message];
  }
  return out;
}
