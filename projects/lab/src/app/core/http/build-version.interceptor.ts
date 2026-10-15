import { HttpErrorResponse, HttpEvent, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';

import { BuildVersionService } from '../system/build-version.service';

/** Notes the server's version from every answer, failed ones included. */
export const buildVersionInterceptor: HttpInterceptorFn = (req, next) => {
  const versions = inject(BuildVersionService);
  return next(req).pipe(
    tap({
      next: (event: HttpEvent<unknown>) => {
        if (event instanceof HttpResponse) versions.fromHeaders(event.headers);
      },
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse) versions.fromHeaders(error.headers);
      },
    }),
  );
};
