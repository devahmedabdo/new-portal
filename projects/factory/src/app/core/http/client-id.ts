import { HttpInterceptorFn } from '@angular/common/http';

/**
 * This browser tab's own id, for as long as the tab lives.
 *
 * Sent on every API call as `x-client-id`, and echoed back by the server on
 * every `document:changed` push the call caused. A document page uses it to
 * tell ITS OWN echo — the post it just made, which it already reloads for — from
 * a change made elsewhere. It deliberately is not the user id: the same person
 * with one document open in two tabs needs the second tab to update.
 *
 * Not stored anywhere. A reload is a new tab as far as this is concerned, and
 * that is correct — a reloaded page has nothing in flight to confuse.
 */
export const CLIENT_ID: string =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Sets `x-client-id` on every API call.
 *
 * Translation bundles are static assets, not API calls — skipped, the same rule
 * `langInterceptor` follows.
 */
export const clientIdInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.url.includes('/i18n/')) return next(req);
  return next(req.clone({ setHeaders: { 'x-client-id': CLIENT_ID } }));
};
