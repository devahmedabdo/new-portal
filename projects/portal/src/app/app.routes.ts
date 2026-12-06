import { Routes } from '@angular/router';
import { permissionGuard } from '@space/core-permissions';
import { pageHead } from '@space/ui';

import { authGuard, guestGuard } from './core/auth/auth.guard';
import { Blank } from './core/layout/blank/blank';
import { Shell } from './core/layout/shell/shell';
import { PERM } from './core/permissions/perm-keys';

/**
 * Portal routes.
 *
 * Every screen is lazy-loaded, gated by the permission its endpoints require,
 * and names itself through `pageHead({ … })`. The guards only hide routes — the
 * server re-checks every call, so a hand-typed URL gets a 403 rather than data.
 *
 * The head lives in route `data` rather than in each page's providers because
 * `<app-page-head>` is rendered once by the SHELL, which sits above a route's
 * injector and could not read a route-level provider. It also means a new
 * screen needs no head markup at all — and `app.routes.spec.ts` checks that
 * every key named here exists, in both bundles, since a missing one renders as
 * itself rather than failing.
 */
/**
 * The catalogue's own crumb. Its three screens are siblings under it, and the
 * section itself has no page — so the crumb has no link.
 */
const CATALOGUE_CRUMB = { labelKey: 'portal.catalogue.title' };

/** The tenants list, which the detail and the bin both sit under. */
const TENANTS_CRUMB = {
  labelKey: 'portal.tenants.title',
  link: ['/tenants'],
};

export const routes: Routes = [
  {
    path: 'auth',
    component: Blank,
    canMatch: [guestGuard],
    children: [
      {
        path: 'login',
        loadComponent: () => import('./modules/auth/login/login').then((m) => m.Login),
      },
      { path: '', redirectTo: 'login', pathMatch: 'full' },
    ],
  },
  {
    path: '',
    component: Shell,
    canMatch: [authGuard],
    children: [
      {
        path: '',
        // The overview draws its own greeting, so it declares no head.
        loadComponent: () =>
          import('./modules/overview/overview-page').then((m) => m.OverviewPage),
      },

      // ----- tenants ------------------------------------------------------------
      {
        path: 'tenants',
        data: pageHead({
          crumbs: [TENANTS_CRUMB],
          descriptionKey: 'portal.tenants.description',
          deleted: { link: '/tenants/deleted', perm: PERM.tenantsViewDeleted },
        }),
        canMatch: [permissionGuard(PERM.tenantsView)],
        loadComponent: () =>
          import('./modules/tenants/list/tenants-page').then((m) => m.TenantsPage),
      },
      {
        // Before `tenants/:id`, or the literal would be read as an id.
        path: 'tenants/deleted',
        data: pageHead({
          crumbs: [TENANTS_CRUMB, { labelKey: 'common.deletedRecords' }],
        }),
        canMatch: [permissionGuard(PERM.tenantsViewDeleted)],
        loadComponent: () =>
          import('./modules/tenants/list/deleted-tenants-page').then((m) => m.DeletedTenantsPage),
      },
      {
        path: 'tenants/:id',
        data: pageHead({
          // Stops one short of the record: the page sets that crumb itself from
          // the tenant it loads (`dynamicLabel`).
          crumbs: [TENANTS_CRUMB],
        }),
        canMatch: [permissionGuard(PERM.tenantsView)],
        loadComponent: () =>
          import('./modules/tenants/detail/tenant-detail-page').then((m) => m.TenantDetailPage),
      },

      // ----- billing ------------------------------------------------------------
      // One permission module (`plans`) covers the package catalogue and the
      // platform invoices: they are the same job seen from two ends.
      {
        path: 'plans',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.plans.title', link: ['/plans'] }],
          descriptionKey: 'portal.plans.description',
        }),
        canMatch: [permissionGuard(PERM.plansView)],
        loadComponent: () => import('./modules/plans/plans-page').then((m) => m.PlansPage),
      },
      {
        path: 'subscription-invoices',
        data: pageHead({
          crumbs: [
            { labelKey: 'portal.subscriptionInvoices.title', link: ['/subscription-invoices'] },
          ],
          descriptionKey: 'portal.subscriptionInvoices.description',
        }),
        canMatch: [permissionGuard(PERM.plansView)],
        loadComponent: () =>
          import('./modules/plans/subscription-invoices-page').then(
            (m) => m.SubscriptionInvoicesPage,
          ),
      },

      // ----- the platform catalogue template -------------------------------------
      // Categories, profiles and tests share `catalogue-templates:view`: they are
      // edited together and there is no operator who may edit a test but not the
      // category it sits in.
      {
        // Before any `catalogue/categories/:id`, or the literal is parsed as an id.
        path: 'catalogue/categories/deleted',
        data: {
          ...pageHead({
            crumbs: [
              CATALOGUE_CRUMB,
              { labelKey: 'portal.catalogue.categories.title', link: ['/catalogue/categories'] },
              { labelKey: 'common.deletedRecords' },
            ],
          }),
          deletedKind: 'categories',
        },
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/deleted/deleted-catalogue-records-page').then(
            (m) => m.DeletedCatalogueRecordsPage,
          ),
      },
      {
        path: 'catalogue/categories',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.categories.title', link: ['/catalogue/categories'] },
          ],
          descriptionKey: 'portal.catalogue.categories.description',
          deleted: { link: '/catalogue/categories/deleted', perm: PERM.catalogueRestore },
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/categories/template-categories-page').then(
            (m) => m.TemplateCategoriesPage,
          ),
      },
      {
        // Before any `catalogue/profiles/:id`, or the literal is parsed as an id.
        path: 'catalogue/profiles/deleted',
        data: {
          ...pageHead({
            crumbs: [
              CATALOGUE_CRUMB,
              { labelKey: 'portal.catalogue.profiles.title', link: ['/catalogue/profiles'] },
              { labelKey: 'common.deletedRecords' },
            ],
          }),
          deletedKind: 'profiles',
        },
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/deleted/deleted-catalogue-records-page').then(
            (m) => m.DeletedCatalogueRecordsPage,
          ),
      },
      {
        path: 'catalogue/profiles',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.profiles.title', link: ['/catalogue/profiles'] },
          ],
          descriptionKey: 'portal.catalogue.profiles.description',
          deleted: { link: '/catalogue/profiles/deleted', perm: PERM.catalogueRestore },
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/profiles/template-profiles-page').then(
            (m) => m.TemplateProfilesPage,
          ),
      },
      {
        // The master parameters every template analysis links its columns to.
        path: 'catalogue/parameters',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.parameters.title', link: ['/catalogue/parameters'] },
          ],
          descriptionKey: 'portal.catalogue.parameters.description',
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/parameters/template-master-parameters-page').then(
            (m) => m.TemplateMasterParametersPage,
          ),
      },
      {
        // Before `catalogue/tests/:id`, or the literal is parsed as an id.
        path: 'catalogue/tests/deleted',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.tests.title', link: ['/catalogue/tests'] },
            { labelKey: 'common.deletedRecords' },
          ],
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/tests/deleted-template-tests-page').then(
            (m) => m.DeletedTemplateTestsPage,
          ),
      },
      {
        path: 'catalogue/tests',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.tests.title', link: ['/catalogue/tests'] },
          ],
          descriptionKey: 'portal.catalogue.tests.description',
          // Offered to whoever can put one back; the list itself asks only for VIEW.
          deleted: { link: '/catalogue/tests/deleted', perm: PERM.catalogueRestore },
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/tests/template-tests-page').then(
            (m) => m.TemplateTestsPage,
          ),
      },
      {
        // Before any `catalogue/letterheads/:id`, or the literal is parsed as an id.
        path: 'catalogue/letterheads/deleted',
        data: {
          ...pageHead({
            crumbs: [
              CATALOGUE_CRUMB,
              { labelKey: 'portal.catalogue.letterheads.title', link: ['/catalogue/letterheads'] },
              { labelKey: 'common.deletedRecords' },
            ],
          }),
          deletedKind: 'letterheads',
        },
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/deleted/deleted-catalogue-records-page').then(
            (m) => m.DeletedCatalogueRecordsPage,
          ),
      },
      {
        // The header-and-footer library: what a design points at, and what a
        // laboratory can import on its own.
        path: 'catalogue/letterheads',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.letterheads.title', link: ['/catalogue/letterheads'] },
          ],
          descriptionKey: 'portal.catalogue.letterheads.description',
          deleted: { link: '/catalogue/letterheads/deleted', perm: PERM.catalogueRestore },
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/letterheads/template-letterheads-page').then(
            (m) => m.TemplateLetterheadsPage,
          ),
      },
      {
        // The designer; `new` for a letterhead not saved yet.
        path: 'catalogue/letterheads/:id',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.letterheads.title', link: ['/catalogue/letterheads'] },
            { labelKey: 'portal.catalogue.letterheads.designer' },
          ],
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/letterheads/template-letterhead-page').then(
            (m) => m.TemplateLetterheadPage,
          ),
      },
      {
        // Before any `catalogue/report-designs/:id`, or the literal is parsed as an id.
        path: 'catalogue/report-designs/deleted',
        data: {
          ...pageHead({
            crumbs: [
              CATALOGUE_CRUMB,
              { labelKey: 'portal.catalogue.reportDesigns.title', link: ['/catalogue/report-designs'] },
              { labelKey: 'common.deletedRecords' },
            ],
          }),
          deletedKind: 'reportDesigns',
        },
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/deleted/deleted-catalogue-records-page').then(
            (m) => m.DeletedCatalogueRecordsPage,
          ),
      },
      {
        // Ready report looks every laboratory can import from its library.
        path: 'catalogue/report-designs',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.reportDesigns.title', link: ['/catalogue/report-designs'] },
          ],
          descriptionKey: 'portal.catalogue.reportDesigns.description',
          deleted: { link: '/catalogue/report-designs/deleted', perm: PERM.catalogueRestore },
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/report-designs/template-report-designs-page').then(
            (m) => m.TemplateReportDesignsPage,
          ),
      },
      {
        // The designer; `new` for a design not saved yet.
        path: 'catalogue/report-designs/:id',
        data: pageHead({
          crumbs: [
            CATALOGUE_CRUMB,
            { labelKey: 'portal.catalogue.reportDesigns.title', link: ['/catalogue/report-designs'] },
            { labelKey: 'portal.catalogue.reportDesigns.designer' },
          ],
        }),
        canMatch: [permissionGuard(PERM.catalogueView)],
        loadComponent: () =>
          import('./modules/catalogue-templates/report-designs/template-report-design-page').then(
            (m) => m.TemplateReportDesignPage,
          ),
      },

      // ----- the platform's servers ---------------------------------------------
      {
        path: 'system',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.system.title' }],
          descriptionKey: 'portal.system.description',
        }),
        canMatch: [permissionGuard(PERM.systemView)],
        loadComponent: () =>
          import('./modules/system/system-status-page').then((m) => m.SystemStatusPage),
      },

      // ----- the desktop app as published ----------------------------------------
      {
        path: 'desktop-app',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.desktopApp.title' }],
          descriptionKey: 'portal.desktopApp.description',
        }),
        canMatch: [permissionGuard(PERM.desktopReleasesView)],
        loadComponent: () => import('./modules/desktop-app/desktop-app-page').then((m) => m.DesktopAppPage),
      },

      // ----- what's new, for every laboratory ------------------------------------
      {
        path: 'release-notes',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.releaseNotes.title' }],
          descriptionKey: 'portal.releaseNotes.description',
        }),
        canMatch: [permissionGuard(PERM.releaseNotesView)],
        loadComponent: () => import('./modules/release-notes/release-notes-page').then((m) => m.ReleaseNotesPage),
      },

      // ----- what failed at the customers -------------------------------------------
      {
        path: 'errors',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.errors.title' }],
          descriptionKey: 'portal.errors.description',
        }),
        canMatch: [permissionGuard(PERM.errorReportsView)],
        loadComponent: () => import('./modules/error-reports/error-reports-page').then((m) => m.ErrorReportsPage),
      },

      // ----- the people we reach out to, and what works ----------------------------------
      {
        path: 'prospects/analysis',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.prospects.title', link: ['/prospects'] }, { labelKey: 'portal.prospects.analysis.title' }],
          descriptionKey: 'portal.prospects.analysis.description',
        }),
        canMatch: [permissionGuard(PERM.prospectsView)],
        loadComponent: () =>
          import('./modules/prospects/analysis/prospect-analysis-page').then((m) => m.ProspectAnalysisPage),
      },
      {
        path: 'prospects',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.prospects.title' }],
          descriptionKey: 'portal.prospects.description',
        }),
        canMatch: [permissionGuard(PERM.prospectsView)],
        loadComponent: () => import('./modules/prospects/prospects-page').then((m) => m.ProspectsPage),
      },

      // ----- the platform's own WhatsApp: its link, and the conversations with prospects ---
      {
        path: 'whatsapp/settings',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.whatsapp.inbox.title', link: ['/whatsapp'] }, { labelKey: 'portal.whatsapp.settings.title' }],
          descriptionKey: 'portal.whatsapp.settings.description',
        }),
        canMatch: [permissionGuard(PERM.whatsappView)],
        loadComponent: () => import('./modules/whatsapp/settings/whatsapp-settings-page').then((m) => m.WhatsappSettingsPage),
      },
      {
        path: 'whatsapp',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.whatsapp.inbox.title' }],
          descriptionKey: 'portal.whatsapp.inbox.description',
        }),
        canMatch: [permissionGuard(PERM.whatsappView)],
        loadComponent: () => import('./modules/whatsapp/inbox/whatsapp-inbox-page').then((m) => m.WhatsappInboxPage),
      },

      // ----- each laboratory's own page and its free year ------------------------------
      {
        path: 'lab-sites',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.labSites.title' }],
          descriptionKey: 'portal.labSites.description',
        }),
        canMatch: [permissionGuard(PERM.tenantsView)],
        loadComponent: () => import('./modules/lab-sites/lab-sites-page').then((m) => m.LabSitesPage),
      },

      // ----- offline licences: cancelled on a PC, seen from another ----------------------
      {
        path: 'licence-alerts',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.licenceAlerts.title' }],
          descriptionKey: 'portal.licenceAlerts.description',
        }),
        canMatch: [permissionGuard(PERM.licencesView)],
        loadComponent: () => import('./modules/licence-alerts/licence-alerts-page').then((m) => m.LicenceAlertsPage),
      },

      // ----- what the laboratories suggest, from their own app ---------------------------
      {
        path: 'suggestions',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.suggestions.title' }],
          descriptionKey: 'portal.suggestions.description',
        }),
        canMatch: [permissionGuard(PERM.tenantsView)],
        loadComponent: () => import('./modules/suggestions/suggestions-page').then((m) => m.SuggestionsPage),
      },

      // ----- demo requests from the landing -------------------------------------------
      {
        path: 'leads',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.leads.title' }],
          descriptionKey: 'portal.leads.description',
        }),
        canMatch: [permissionGuard(PERM.siteLeadsView)],
        loadComponent: () => import('./modules/site-leads/site-leads-page').then((m) => m.SiteLeadsPage),
      },

      // ----- operators ----------------------------------------------------------
      {
        path: 'admins',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.admins.title', link: ['/admins'] }],
          descriptionKey: 'portal.admins.description',
        }),
        canMatch: [permissionGuard(PERM.adminsView)],
        loadComponent: () => import('./modules/admins/admins-page').then((m) => m.AdminsPage),
      },
      {
        path: 'admin-roles',
        data: pageHead({
          crumbs: [{ labelKey: 'portal.adminRoles.title', link: ['/admin-roles'] }],
          descriptionKey: 'portal.adminRoles.description',
          deleted: { link: '/admin-roles/deleted', perm: PERM.adminRolesViewDeleted },
        }),
        canMatch: [permissionGuard(PERM.adminRolesView)],
        loadComponent: () =>
          import('./modules/admin-roles/admin-roles-page').then((m) => m.AdminRolesPage),
      },
      {
        // A deleted role is worth keeping reachable: a role IS its set of
        // permissions, and rebuilding one from memory is how a role comes back
        // with the wrong boxes ticked.
        path: 'admin-roles/deleted',
        data: pageHead({
          crumbs: [
            { labelKey: 'portal.adminRoles.title', link: ['/admin-roles'] },
            { labelKey: 'common.deletedRecords' },
          ],
        }),
        canMatch: [permissionGuard(PERM.adminRolesViewDeleted)],
        loadComponent: () =>
          import('./modules/admin-roles/deleted-admin-roles-page').then(
            (m) => m.DeletedAdminRolesPage,
          ),
      },

      // Where a failed permission guard lands.
      {
        path: 'forbidden',
        loadComponent: () => import('@space/ui').then((m) => m.NoPer),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
