import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { LangService } from '@space/core-translate';

/**
 * Sets `x-lang` on every API call, so the server's error messages ("No room
 * has this code") come back in the language on screen. Translation bundles
 * are the app's own files, not API calls — they are left alone.
 */
export const langInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.url.includes('/i18n/')) return next(req);
  return next(req.clone({ setHeaders: { 'x-lang': inject(LangService).lang() } }));
};
