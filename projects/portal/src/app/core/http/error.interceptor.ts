import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiForbiddenError, ApiUnauthorizedError, ApiValidationError } from '@space-core-http';
import { ToastService } from '@space-ui/ui';
import { catchError, throwError } from 'rxjs';

import { AuthService } from '../auth/auth.service';

/**
 * Unwraps the HelpDesk API's Laravel error envelope into typed errors:
 *
 *   401                 session is over — there is no refresh to fall back on
 *   403                 authenticated but not permitted
 *   422  { message, errors: { field: string[] } }
 *   other { message }
 *
 * The legacy client did this per call site: every `.subscribe({ error })`
 * cleared its own loading flag, raised its own toast and branched on 422 by
 * hand, about sixty times. It is centralised here so screens only handle what
 * is specific to them.
 *
 * 422 is never toasted — the form renders those against the offending fields.
 * Neither is 401, which becomes a redirect the user can see for themselves.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toaster = inject(ToastService);
  const transloco = inject(TranslocoService);
  const auth = inject(AuthService);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) return throwError(() => error);

      const body = error.error as
        | { message?: string; errors?: Record<string, string[] | string> }
        | string
        | null;
      const payload = typeof body === 'string' ? null : body;

      const message =
        payload?.message?.trim() ||
        String(transloco.translate(error.status === 0 ? 'errors.network' : 'errors.generic'));

      if (error.status === 401) {
        // No refresh token exists on this API, so an expired session is final.
        auth.forceLogout();
        return throwError(() => new ApiUnauthorizedError(message));
      }

      if (error.status === 403) {
        toaster.show({
          message: String(transloco.translate('errors.forbidden')),
          icon: 'lock-password',
          type: 'warning',
        });
        return throwError(() => new ApiForbiddenError(message));
      }

      if (error.status === 422) {
        return throwError(() => new ApiValidationError(message, toFieldLists(payload?.errors)));
      }

      // Reads fail visibly enough through the table/page error state.
      if (req.method !== 'GET') {
        toaster.show({ message, icon: 'circle-error', type: 'error' });
      }

      return throwError(() => new ApiError(message, error.status));
    }),
  );
};

/** Laravel sends `string[]` per field, but tolerate a bare string. */
function toFieldLists(
  errors: Record<string, string[] | string> | undefined,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [field, value] of Object.entries(errors ?? {})) {
    out[field] = Array.isArray(value) ? value : [value];
  }
  return out;
}
