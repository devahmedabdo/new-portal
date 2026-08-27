import { Routes } from '@angular/router';
import { permissionGuard } from '@space-core-permissions';

import { authGuard, guestGuard } from './core/auth/auth.guard';
import { Blank } from './core/layout/blank/blank';
import { Shell } from './core/layout/shell/shell';
import { PERM } from './core/permissions/perm-keys';
import { pageHead } from '@space-ui/ui';

/**
 * HelpDesk routes.
 *
 * Every screen is lazy-loaded and gated by the permission its endpoints
 * require. The guards only hide routes — the server re-checks every call, so a
 * hand-typed URL gets a 403 rather than data.
 *
 * Two things changed from the legacy routing on purpose:
 * - the password-reset states are their own routes instead of four modes of the
 *   login component switched by a field and a query param;
 * - `kb` sits inside the authenticated shell. It was declared OUTSIDE the guard
 *   in `app-routing.module.ts`, which left the knowledge base reachable
 *   anonymously.
 */
export const routes: Routes = [
  {
    path: 'auth',
    component: Blank,
    canMatch: [guestGuard],
    children: [
      { path: '', redirectTo: 'login', pathMatch: 'full' },
      {
        path: 'login',
        loadComponent: () => import('./modules/auth/login/login').then((m) => m.Login),
      },
      {
        path: 'forgot-password',
        loadComponent: () =>
          import('./modules/auth/forgot-password/forgot-password').then((m) => m.ForgotPassword),
      },
      {
        path: 'reset-password',
        loadComponent: () =>
          import('./modules/auth/reset-password/reset-password').then((m) => m.ResetPassword),
      },
    ],
  },

  // The legacy app served the login screen from /login as well as /auth.
  { path: 'login', redirectTo: 'auth/login', pathMatch: 'full' },
  { path: 'reset-password', redirectTo: 'auth/reset-password' },

  {
    path: '',
    component: Shell,
    canMatch: [authGuard],
    children: [
      {
        // No permission gate: this only ever reads and writes the caller's
        // own account, so having one would be a gate on being signed in.
        path: 'profile',
        loadComponent: () =>
          import('./modules/profile/profile-page').then((m) => m.ProfilePage),
        data: pageHead({ crumbs: [{ labelKey: 'hd.profile.title', link: ['/profile'] }] }),
      },
      {
        path: 'tickets',
        loadComponent: () =>
          import('./modules/tickets/tickets-page').then((m) => m.TicketsPage),
        data: pageHead({ crumbs: [{ labelKey: 'hd.tickets.title', link: ['/tickets'] }] }),
      },
      {
        path: 'tickets/:uuid',
        loadComponent: () =>
          import('./modules/tickets/ticket-detail-page').then((m) => m.TicketDetailPage),
        // One crumb only: the page appends the ticket number itself once it
        // loads (`dynamicLabel`), giving `التذاكر › #123`.
        data: pageHead({ crumbs: [{ labelKey: 'hd.tickets.title', link: ['/tickets'] }] }),
      },

      {
        path: 'customer-success',
        canMatch: [permissionGuard(PERM.customerSuccessView)],
        loadComponent: () =>
          import('./modules/customer-success/customer-success-page').then(
            (m) => m.CustomerSuccessPage,
          ),
        data: pageHead({
          crumbs: [{ labelKey: 'hd.cs.title', link: ['/customer-success'] }],
        }),
      },
      {
        path: 'customer-success/:key',
        canMatch: [permissionGuard(PERM.customerSuccessView)],
        loadComponent: () =>
          import('./modules/customer-success/client-detail-page').then(
            (m) => m.ClientDetailPage,
          ),
        // The page appends the client's trade name once the aggregate lands.
        data: pageHead({
          crumbs: [{ labelKey: 'hd.cs.title', link: ['/customer-success'] }],
        }),
      },
      {
        path: 'sales',
        canMatch: [permissionGuard(PERM.salesView)],
        loadComponent: () => import('./modules/sales/sales-page').then((m) => m.SalesPage),
        data: pageHead({ crumbs: [{ labelKey: 'hd.sales.title', link: ['/sales'] }] }),
      },
      {
        path: 'sales/new',
        canMatch: [permissionGuard(PERM.salesCreate)],
        loadComponent: () =>
          import('./modules/sales/add-request-page').then((m) => m.AddRequestPage),
        data: pageHead({
          crumbs: [
            { labelKey: 'hd.sales.title', link: ['/sales'] },
            { labelKey: 'hd.sales.add' },
          ],
        }),
      },
      {
        path: 'settings',
        loadChildren: () =>
          import('./modules/settings/settings.routes').then((m) => m.SETTINGS_ROUTES),
      },

      // Where a failed permission guard lands.
      {
        path: 'forbidden',
        loadComponent: () => import('@space-ui/ui').then((m) => m.NoPer),
      },
      {
        // The sidebar has always linked الرئيسية here; until now it redirected
        // to the tickets list, so the entry pointed at another entry.
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./modules/home/home-page').then((m) => m.HomePage),
        data: pageHead({ crumbs: [{ labelKey: 'hd.home.title', link: ['/'] }] }),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];

/**
 * Not yet ported, and so deliberately absent from the sidebar: with no route
 * to match, a link falls through the wildcard and lands the user on tickets,
 * which reads as a bug rather than as a screen that does not exist yet.
 *
 * Each becomes a child of the shell above, with `canMatch: [permissionGuard]`
 * where a permission applies.
 */
export const PLANNED_ROUTES = {
  /** `/` currently redirects to tickets. The API has a `dashboard` endpoint. */
  home: { path: '', perm: null },
  /** Knowledge base. Never surveyed; the legacy category editor wants a rich-text editor. */
  kb: { path: 'kb', perm: null },
} as const;
