import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injector } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import {
  ApiError,
  ApiForbiddenError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '@space/core-http';

import { FeaturesService } from '../system/features.service';
import { PATIENT_CALL } from './patient-call';
import { BRANCH_SERVER_REFUSALS, COPY_REFUSALS } from '../copy/branch-copy';

/**
 * Unwraps the LIS error envelope into the typed errors the rest of the app
 * catches (API guide section 1).
 *
 *   400/401/402/403/404  { success: false, message }
 *   422                  { success: false, message, errors: { "name.ar": "required" } }
 *   unknown route        { message, path }            <- no `success` key
 *
 * `message` arrives already translated into the `x-lang` language, so it is
 * shown verbatim rather than being re-keyed through transloco.
 *
 * 402 is NOT 403 and must never be folded into it (API guide section 15.3):
 * the user is signed in and permitted — it is the lab's PLAN that does not
 * include the feature, or its subscription that has lapsed (writes only), or
 * an operator's suspension. "غير مصرح لك" would tell them the wrong thing, so
 * a 402 stays a plain `ApiError` with status 402 carrying the server's own
 * words (`featureNotInPlan`, `subscriptionExpired`, `subscriptionSuspended`).
 *
 * A 402 also means the screens may be out of date — they read the plan once
 * per session — so the features are asked for again (`FeaturesService.refresh`)
 * and the button that was just refused disappears if the plan no longer has it.
 *
 * 401 is NOT toasted here: `authTokenInterceptor` refreshes and retries, and
 * only a failed refresh reaches the user (as a redirect to login). 422 is not
 * toasted either — the form renders those errors against the offending
 * fields.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toaster = inject(ToastService);
  const transloco = inject(TranslocoService);
  // Looked up only on a 402: FeaturesService reaches /init through HttpClient,
  // and resolving it while the interceptor chain is built would be circular.
  const injector = inject(Injector);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) return throwError(() => error);

      const body = error.error as
        | { success?: boolean; message?: string; errors?: Record<string, string> }
        | string
        | null;
      const payload = typeof body === 'string' ? null : body;
      // A branch copy's refusal (D37) is worded here: the server says it in English only.
      const copyReason = error.status === 402 || error.status === 409 ? payload?.errors?.['copy'] : undefined;
      // An offline laboratory's branch server's (D40), the same way — a 402 only: `errors.branch` is a form field's name elsewhere.
      const branchReason = error.status === 402 ? payload?.errors?.['branch'] : undefined;
      const message =
        (copyReason && (COPY_REFUSALS as readonly string[]).includes(copyReason)
          ? String(transloco.translate(`lis.copy.refused.${copyReason}`))
          : branchReason && (BRANCH_SERVER_REFUSALS as readonly string[]).includes(branchReason)
            ? String(transloco.translate(`lis.branchServer.refused.${branchReason}`))
            : '') ||
        payload?.message?.trim() ||
        String(transloco.translate(error.status === 0 ? 'errors.network' : 'common.error'));

      const apiError = toTypedError(error.status, message, payload?.errors);

      // The plan refused it — the menus may still offer what it no longer has.
      if (error.status === 402) injector.get(FeaturesService).refresh();

      // A patient page says it beside the field instead (`PATIENT_CALL`).
      const silent =
        error.status === 401 || error.status === 422 || req.method === 'GET' || req.context.get(PATIENT_CALL);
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
    case 402:
      // Payment Required — deliberately not ApiForbiddenError (see above).
      return new ApiError(message, 402);
    case 403:
      return new ApiForbiddenError(message);
    case 422:
      // The LIS keys `errors` by field path with a single message each; the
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
