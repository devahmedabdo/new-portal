import { Routes } from '@angular/router';
import { pageHead } from '@space/ui';

import { Shell } from './core/layout/shell/shell';

/**
 * Seven screens, all inside the one shell and all lazy.
 *
 * There is no auth: the device is the credential. A convoy team shares one
 * tablet, and a login on a machine with no network to check it against would
 * be a lock with the key taped to it.
 *
 * The old app's routes map onto these as: `/system` → `/register`,
 * `/patients` → `/visits`, `/helper` → `/lab`, `/payments` → `/accounts`,
 * `/priceList` → `/price-list`, `/setting` → `/settings`. The redirects below
 * keep an old bookmark (or a home-screen shortcut) working.
 */
export const routes: Routes = [
  {
    path: '',
    component: Shell,
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./modules/home/home-page').then((m) => m.HomePage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.home.title', link: ['/'] }],
          descriptionKey: 'cv.home.description',
          showBreadcrumb: false,
        }),
      },
      {
        path: 'register',
        loadComponent: () =>
          import('./modules/register/register-page').then((m) => m.RegisterPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.register.title', link: ['/register'] }],
          descriptionKey: 'cv.register.description',
          showBreadcrumb: false,
        }),
      },
      {
        path: 'visits',
        loadComponent: () => import('./modules/visits/visits-page').then((m) => m.VisitsPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.visits.title', link: ['/visits'] }],
          descriptionKey: 'cv.visits.description',
          showBreadcrumb: false,
        }),
      },
      {
        path: 'lab',
        loadComponent: () => import('./modules/lab/lab-page').then((m) => m.LabPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.lab.title', link: ['/lab'] }],
          descriptionKey: 'cv.lab.description',
          showBreadcrumb: false,
        }),
      },
      {
        path: 'accounts',
        loadComponent: () =>
          import('./modules/accounts/accounts-page').then((m) => m.AccountsPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.accounts.title', link: ['/accounts'] }],
          descriptionKey: 'cv.accounts.description',
          showBreadcrumb: false,
        }),
      },
      {
        path: 'price-list',
        loadComponent: () =>
          import('./modules/price-list/price-list-page').then((m) => m.PriceListPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.priceList.title', link: ['/price-list'] }],
          descriptionKey: 'cv.priceList.description',
          showBreadcrumb: false,
        }),
      },
      {
        path: 'convoys',
        loadComponent: () =>
          import('./modules/convoys/convoys-page').then((m) => m.ConvoysPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.convoy.title', link: ['/convoys'] }],
          showBreadcrumb: false,
        }),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./modules/settings/settings-page').then((m) => m.SettingsPage),
        data: pageHead({
          crumbs: [{ labelKey: 'cv.settings.title', link: ['/settings'] }],
          descriptionKey: 'cv.settings.description',
          showBreadcrumb: false,
        }),
      },

      // Bookmarks and home-screen shortcuts from the previous app.
      { path: 'system', redirectTo: 'register' },
      { path: 'patients', redirectTo: 'visits' },
      { path: 'helper', redirectTo: 'lab' },
      { path: 'payments', redirectTo: 'accounts' },
      { path: 'priceList', redirectTo: 'price-list' },
      { path: 'setting', redirectTo: 'settings' },

      { path: '**', redirectTo: '' },
    ],
  },
];
