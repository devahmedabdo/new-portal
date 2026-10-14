import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

import { AuthService } from './auth.service';

/**
 * Gate for everything behind the dashboard shell.
 *
 * ## What was wrong without it
 *
 * Only the PERMISSION guards were on the routes, and a permission guard asks
 * "may this user see this screen", not "is there a user". Signed out, the
 * permission store is empty, so `/patients` was refused and bounced to
 * `/forbidden` — but `/`, `/home` and every screen whose route carries no
 * permission opened in full: the rail, the header, the page chrome, and a
 * stream of 401s behind it. Typing any URL got in.
 *
 * `canMatch`, not `canActivate`: a refused `canMatch` leaves the route
 * unmatched, so the lazy chunk behind it is never even fetched. A signed-out
 * visitor should not be downloading the visits screen.
 *
 * The session is restored by an app initializer before the router runs, so an
 * authenticated reload never blinks through the login screen.
 */
export const authGuard: CanMatchFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated() ? true : router.createUrlTree(['/auth/login']);
};

/** The reverse gate: a signed-in user has no business on the login screen. */
export const guestGuard: CanMatchFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated() ? router.createUrlTree(['/']) : true;
};
