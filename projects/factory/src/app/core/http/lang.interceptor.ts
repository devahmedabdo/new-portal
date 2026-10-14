import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { LangService } from '@space/core-translate';

/**
 * Sets `x-lang` on every API call.
 *
 * The header decides the language of translated error messages and of the
 * `label` a `/lookup` endpoint returns (the server localizes it before it ever
 * reaches us). It wins over `Accept-Language`, which the browser sends anyway.
 *
 * Translation bundles are static assets, not API calls — skip them.
 */
export const langInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.url.includes('/i18n/')) return next(req);
  const lang = inject(LangService).lang();
  return next(req.clone({ setHeaders: { 'x-lang': lang } }));
};
