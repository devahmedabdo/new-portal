import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { catchError, throwError } from 'rxjs';

/**
 * Turns the API's error envelope — `{ success: false, message, errors? }`,
 * `message` already in the `x-lang` language — into an `ApiError` the screens
 * show in place. Nothing is toasted here: every call in this app is made by a
 * screen that has its own spot for what went wrong.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const transloco = inject(TranslocoService);
  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) return throwError(() => error);
      const body = (typeof error.error === 'object' ? error.error : null) as
        | { message?: string; errors?: Record<string, string> }
        | null;
      const message: string =
        body?.message?.trim() || String(transloco.translate(error.status === 0 ? 'errors.network' : 'errors.generic'));
      if (error.status === 422) {
        const errors = Object.fromEntries(Object.entries(body?.errors ?? {}).map(([field, text]) => [field, [text]]));
        return throwError(() => new ApiValidationError(message, errors));
      }
      return throwError(() => new ApiError(message, error.status));
    }),
  );
};
