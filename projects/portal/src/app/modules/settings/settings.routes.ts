import { Routes } from '@angular/router';
import { permissionGuard } from '@space-core-permissions';
import { pageHead } from '@space-ui/ui';

import { PERM } from '../../core/permissions/perm-keys';

/**
 * Settings (`/settings/*`).
 *
 * The legacy app was ONE component with an `nz-tabset` and a `?tab=` query
 * param, which meant every tab's data loaded behind the same route and none of
 * them were linkable. Each is its own lazy route here, so a screen can be
 * bookmarked, deep-linked from a notification, and permission-gated on its own.
 *
 * `permissionGuard` hides a screen the user cannot use; the server re-checks
 * every call, so a hand-typed URL gets a 403 rather than data.
 */
export const SETTINGS_ROUTES: Routes = [
  {
    path: 'users',
    canMatch: [permissionGuard(PERM.usersManage)],
    loadComponent: () => import('./users/users-page').then((m) => m.UsersPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.users.title', link: ['/settings/users'] },
      ],
    }),
  },

  {
    path: 'roles',
    canMatch: [permissionGuard(PERM.rolesManage)],
    loadComponent: () => import('./roles/roles-page').then((m) => m.RolesPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.roles.title', link: ['/settings/roles'] },
      ],
    }),
  },
  {
    path: 'plans',
    canMatch: [permissionGuard(PERM.packagesManage)],
    loadComponent: () => import('./plans/plans-page').then((m) => m.PlansPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.plans.title', link: ['/settings/plans'] },
      ],
    }),
  },
  {
    path: 'alerts',
    canMatch: [permissionGuard(PERM.alertsManage)],
    loadComponent: () => import('./alerts/alerts-page').then((m) => m.AlertsPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.alerts.title', link: ['/settings/alerts'] },
      ],
    }),
  },
  {
    path: 'sections',
    canMatch: [permissionGuard(PERM.sectionsManage)],
    loadComponent: () => import('./sections/sections-page').then((m) => m.SectionsPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.sections.title', link: ['/settings/sections'] },
      ],
    }),
  },
  {
    path: 'activities',
    canMatch: [permissionGuard(PERM.activitiesManage)],
    loadComponent: () => import('./activities/activities-page').then((m) => m.ActivitiesPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.activities.title', link: ['/settings/activities'] },
      ],
    }),
  },
  {
    path: 'banned-names',
    canMatch: [permissionGuard(PERM.bannedNamesManage)],
    loadComponent: () =>
      import('./banned-names/banned-names-page').then((m) => m.BannedNamesPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.bannedNames.title', link: ['/settings/banned-names'] },
      ],
    }),
  },

  {
    path: 'marketplace',
    canMatch: [permissionGuard(PERM.marketplaceView)],
    loadComponent: () => import('./marketplace/marketplace-page').then((m) => m.MarketplacePage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.marketplace.title', link: ['/settings/marketplace'] },
      ],
    }),
  },
  {
    path: 'versions',
    canMatch: [permissionGuard(PERM.versionsManage)],
    loadComponent: () => import('./versions/versions-page').then((m) => m.VersionsPage),
    data: pageHead({
      crumbs: [
        { labelKey: 'hd.settings.title' },
        { labelKey: 'hd.settings.versions.title', link: ['/settings/versions'] },
      ],
    }),
  },

  { path: '', redirectTo: 'users', pathMatch: 'full' },
];

/**
 * The two settings screens still unbuilt.
 *
 * `packages` is blocked on a design decision. `emails` no longer is — the
 * editor it was waiting for now exists — and is just unwritten.
 */
export const SETTINGS_TODO = {
  packages: {
    perm: PERM.packagesManage,
    api: 'plans/list|store|update|delete',
    note: 'The legacy budget screen — 524 lines of pricing tiers and a feature matrix. Worth designing rather than transliterating.',
  },
  emails: {
    perm: PERM.emailsManage,
    api: 'settings/emails/list|{uuid}',
    note: 'UNBLOCKED: template bodies go in <sa-editor>, the same control app versions uses. Likely also wants merge-variable insertion, which the editor does not do yet.',
  },
} as const;
