import { HttpInterceptorFn } from '@angular/common/http';

/**
 * The portal is Arabic-only, so the language headers are constants rather than
 * a `LangService` read.
 *
 * The legacy client sent `Accept-Language: ar` everywhere EXCEPT any URL
 * containing "refresh", where it sent `en` — undocumented, and it made the
 * one screen that refreshes the session report its errors in the wrong
 * language. Not reproduced.
 *
 * Translation bundles are static assets, not API calls — skip them.
 */
const LANG = 'ar';

export const langInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.url.includes('/i18n/')) return next(req);

  return next(
    req.clone({
      setHeaders: {
        'Accept-Language': LANG,
        // The API reads its own `lang` header on the auth endpoints.
        lang: LANG,
      },
    }),
  );
};
