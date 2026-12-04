import { inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { Observable, distinctUntilChanged, filter, map, of, switchMap, timer } from 'rxjs';

/** How long a navigation may take before it is shown — under it, a fast screen would only flicker. */
export const NAVIGATION_SHOW_AFTER_MS = 150;

/**
 * Whether a navigation is under way and has taken long enough to show: true
 * from `NAVIGATION_SHOW_AFTER_MS` after it starts until it ends, is cancelled
 * or fails. Most of that time, entering a screen, is its code downloading —
 * the dashboard carries the charts — and nothing else on the page says so.
 */
export function navigationInProgress(events: Observable<unknown>, showAfterMs = NAVIGATION_SHOW_AFTER_MS): Observable<boolean> {
  return events.pipe(
    filter(
      (event) =>
        event instanceof NavigationStart ||
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError,
    ),
    map((event) => event instanceof NavigationStart),
    switchMap((started) => (started ? timer(showAfterMs).pipe(map(() => true)) : of(false))),
    distinctUntilChanged(),
  );
}

/** `navigationInProgress` for the app's router, as a signal — call in an injection context. */
export function injectNavigationInProgress() {
  return toSignal(navigationInProgress(inject(Router).events), { initialValue: false });
}
