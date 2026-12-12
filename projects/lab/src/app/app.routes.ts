import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { permissionGuard } from '@space/core-permissions';
import { pageHead } from '@space/ui';

import { authGuard, guestGuard } from './core/auth/auth.guard';
import { desktopGuard, setupGuard } from './core/desktop/desktop';
import { Blank } from './core/layout/blank/blank';
import { Dashboard } from './core/layout/dashboard/dashboard';
import { menuRoute, withMenuCrumbs } from './core/navigation/menu-crumbs';
import { MENUS } from './core/navigation/menus';
import { PERM } from './core/permissions/perm-keys';
import { ANALYTICS_REPORTS, reportTitleKey } from './modules/analytics/analytics-catalog';
import { Login } from './modules/auth/login/login';
import { IconViewer } from './modules/icon/test';
import { PatientSessionStore } from './modules/patient-access/data-access/patient-session';

/**
 * Lab routes, grouped the way the work flows (API guide section 11).
 *
 * Every screen is lazy-loaded, gated by the permission its endpoints require,
 * and names itself through `pageHead({ … })`. The guard only hides the route —
 * the server re-checks each call.
 *
 * The head lives in route `data` rather than in each page's providers because
 * `<app-page-head>` is rendered once by the LAYOUT, which sits above a route's
 * injector and could not read a route-level provider. It also means a new
 * screen needs no head markup at all.
 */

/** Crumbs more than one screen sits under. */
const PATIENTS_CRUMB = { labelKey: 'lis.patients.title', link: ['/patients'] };
const VISITS_CRUMB = { labelKey: 'lis.visits.title', link: ['/visits'] };
const PRICE_LISTS_CRUMB = { labelKey: 'lis.priceLists.title', link: ['/price-lists'] };
const INSTRUMENTS_CRUMB = { labelKey: 'lis.instruments.title', link: ['/instruments'] };
const ANALYTICS_CRUMB = { labelKey: 'lis.analytics.title', link: ['/analytics'] };
const REPORT_TEMPLATES_CRUMB = {
  labelKey: 'lis.reportTemplates.title',
  link: ['/report-templates'],
};
const EXPENSES_CRUMB = { labelKey: 'lis.expenses.title', link: ['/expenses'] };
const SUPPLIERS_CRUMB = { labelKey: 'lis.suppliers.title', link: ['/suppliers'] };
const SUPPLIER_BILLS_CRUMB = { labelKey: 'lis.supplierBills.title', link: ['/supplier-bills'] };
const TAXES_CRUMB = { labelKey: 'lis.taxes.title', link: ['/taxes'] };
const WHATSAPP_CRUMB = { labelKey: 'lis.whatsapp.title', link: ['/whatsapp'] };

// Wrapped: a screen a menu page lists gets the menu first in its trail.
export const routes: Routes = withMenuCrumbs([
  // FIRST, and it has to be. `path: ''` below matches the start of EVERY url,
  // so the router tries the shell for `/auth/login` too — and runs `authGuard`
  // on it. Placed after the shell, a signed-out visitor was sent to
  // `/auth/login`, which tried the shell, which sent them to `/auth/login`,
  // for ever: the page never drew and nothing was logged, because a redirect
  // loop is not an error. The portal has always had `auth` first.
  {
    path: 'auth',
    component: Blank,
    canMatch: [guestGuard],
    children: [
      { path: 'login', component: Login },
      {
        // The same screen, signed out, from the login screen's "This PC": the
        // way back in when nobody can sign in (a temporary administrator
        // password), and the connector before anyone has. Desktop app only.
        path: 'this-pc',
        canMatch: [desktopGuard],
        data: { ...pageHead({ crumbs: [{ labelKey: 'lis.thisPc.title', link: ['/auth/this-pc'] }] }), signedOut: true },
        loadComponent: () => import('./modules/this-pc/this-pc-page').then((m) => m.ThisPcPage),
      },
    ],
  },
  {
    // A PATIENT reading their own results online: no staff session, no shell,
    // no guard — the lab API decides what a patient may read. Before the shell
    // for the same reason as `auth`: `path: ''` would run `authGuard` here and
    // send the patient to the staff login.
    path: 'patient',
    children: [
      {
        // The phone sign-in: `/patient?lab=<service code>`.
        path: '',
        loadComponent: () =>
          import('./modules/patient-access/sign-in/patient-sign-in-page').then((m) => m.PatientSignInPage),
      },
      {
        path: 'results',
        loadComponent: () =>
          import('./modules/patient-access/results/patient-results-page').then((m) => m.PatientResultsPage),
      },
      {
        // Booking a home visit: `/patient/home-visit?lab=<service code>`, or on the laboratory's own host.
        path: 'home-visit',
        loadComponent: () =>
          import('./modules/patient-access/home-visit/patient-home-visit-page').then((m) => m.PatientHomeVisitPage),
      },
    ],
  },
  {
    // Where a laboratory's own host sends its patients (`almehwar.spacea.dev/results`, its
    // website's "My results"): their results when signed in on this phone, else the sign-in.
    path: 'results',
    pathMatch: 'full',
    redirectTo: () => (inject(PatientSessionStore).session() ? '/patient/results' : '/patient'),
  },
  {
    // What the link in a result message and the QR on a report open: one visit. Short, for the QR.
    path: 'r/:token',
    loadComponent: () => import('./modules/patient-access/link/patient-link-page').then((m) => m.PatientLinkPage),
  },
  {
    // Setting up this PC — in the desktop app's SETTINGS window only, which
    // shows this app's own bundled build there (D22): the first run,
    // installing the laboratory server, pairing. Before the shell, like
    // `auth`, because `path: ''` would run its guard here too.
    path: 'setup',
    component: Blank,
    canMatch: [setupGuard],
    children: [
      {
        path: '',
        data: pageHead({ crumbs: [{ labelKey: 'lis.setup.title', link: ['/setup'] }] }),
        loadComponent: () => import('./modules/setup/setup-page').then((m) => m.SetupPage),
      },
    ],
  },
  {
    path: '',
    component: Dashboard,
    // NOTHING behind the shell opens signed out. The permission guards below
    // answer a different question — "may this user see this screen" — and a
    // screen that asks for no permission was answering "yes" to a visitor who
    // had never logged in.
    canMatch: [authGuard],
    children: [
      // The lab landing screen. No permission guard: every signed-in user gets
      // it, and each tile hides itself when its own permission is missing.
      {
        path: '',
        // The home screen draws its own greeting, so it declares no head.
        loadComponent: () => import('./modules/home/home-page').then((m) => m.HomePage),
      },


      // ----- menu pages ----------------------------------------------------------
      // Accounting, Catalogue, Settings: each a page of its screens as cards,
      // and one entry in the sidebar (`core/navigation/menus.ts`). No guard:
      // the page shows only the screens the user may open.
      menuRoute(MENUS.accounting),
      menuRoute(MENUS.catalogue),
      menuRoute(MENUS.settings),

      // ----- lab ---------------------------------------------------------------
      {
        path: 'patients',
        canMatch: [permissionGuard(PERM.patientsView)],
        data: pageHead({ crumbs: [PATIENTS_CRUMB] }),
        loadComponent: () =>
          import('./modules/patients/patients-page').then((m) => m.PatientsPage),
      },
      {
        // One patient, whole: their visits, invoices, payments and results. The
        // trail stops at the list: the page names the patient itself once it
        // has loaded (`dynamicLabel`). A literal child such as `patients/deleted`
        // must be declared ABOVE this, or it is read as an id.
        path: 'patients/:id',
        canMatch: [permissionGuard(PERM.patientsView)],
        data: pageHead({ crumbs: [PATIENTS_CRUMB] }),
        loadComponent: () =>
          import('./modules/patients/detail/patient-detail-page').then((m) => m.PatientDetailPage),
      },
      {
        path: 'visits',
        canMatch: [permissionGuard(PERM.visitsView)],
        data: pageHead({ crumbs: [VISITS_CRUMB] }),
        loadComponent: () => import('./modules/visits/list/visits-page').then((m) => m.VisitsPage),
      },
      {
        // The visit form is a page of its own — a new visit …
        // Declared before `visits/:id`, or `new` would be read as an id.
        path: 'visits/new',
        canMatch: [permissionGuard(PERM.visitsCreate)],
        // The route knows which of the two this is, so the page no longer
        // decides its own heading.
        data: pageHead({ crumbs: [VISITS_CRUMB, { labelKey: 'lis.visits.add' }] }),
        loadComponent: () =>
          import('./modules/visits/form/visit-form-page').then((m) => m.VisitFormPage),
      },
      {
        // … and what an existing visit may still change.
        path: 'visits/:id/edit',
        canMatch: [permissionGuard(PERM.visitsUpdate)],
        data: pageHead({ crumbs: [VISITS_CRUMB, { labelKey: 'lis.visits.edit' }] }),
        loadComponent: () =>
          import('./modules/visits/form/visit-form-page').then((m) => m.VisitFormPage),
      },
      {
        // One screen now: the worklist beside the open visit. An old link to a
        // visit — a bookmark, a notification — still opens that visit in it.
        path: 'visits/:id',
        // A function: a `:id` inside a redirect's QUERY string is read from the
        // old URL's query params, not the path, and arrives as "undefined".
        redirectTo: ({ params }) => `/visits?selected=${encodeURIComponent(params['id'])}`,
      },
      {
        // The doctors a visit names — added here, or by a new name typed on a visit.
        path: 'doctors',
        canMatch: [permissionGuard(PERM.doctorsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.doctors.title', link: ['/doctors'] }] }),
        loadComponent: () => import('./modules/doctors/doctors-page').then((m) => m.DoctorsPage),
      },
      {
        // Duplicate patients folded into one file — the possible duplicates and
        // the past merges. Patients and doctors are one page, told apart by
        // `mergeKind`, each behind its own grant.
        path: 'merge/patients',
        canMatch: [permissionGuard(PERM.patientsMerge)],
        data: {
          ...pageHead({ crumbs: [{ labelKey: 'lis.merge.patients.title', link: ['/merge/patients'] }], descriptionKey: 'lis.merge.patients.description' }),
          mergeKind: 'patients',
        },
        loadComponent: () => import('./modules/merge/merge-page').then((m) => m.MergePage),
      },
      {
        path: 'merge/doctors',
        canMatch: [permissionGuard(PERM.doctorsMerge)],
        data: {
          ...pageHead({ crumbs: [{ labelKey: 'lis.merge.doctors.title', link: ['/merge/doctors'] }], descriptionKey: 'lis.merge.doctors.description' }),
          mergeKind: 'doctors',
        },
        loadComponent: () => import('./modules/merge/merge-page').then((m) => m.MergePage),
      },
      {
        // One doctor: what he refers and earns. The trail stops at the list; the
        // page names the doctor itself once loaded (`dynamicLabel`).
        path: 'doctors/:id',
        canMatch: [permissionGuard(PERM.doctorsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.doctors.title', link: ['/doctors'] }] }),
        loadComponent: () => import('./modules/doctors/detail/doctor-detail-page').then((m) => m.DoctorDetailPage),
      },
      {
        /*
         * Result entry starts from a visit, so this IS the visits worklist — at its
         * own address rather than a redirect to `/visits`. Redirected, the sidebar
         * lit «الزيارات» and dropped «إدخال النتائج» the moment it was clicked, as
         * though the click had led somewhere else. The page keeps its list in the
         * URL relative to its own route, so a visit opened here stays here.
         */
        path: 'results/entry',
        canMatch: [permissionGuard(PERM.visitsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.results.enter', link: ['/results/entry'] }] }),
        loadComponent: () => import('./modules/visits/list/visits-page').then((m) => m.VisitsPage),
      },
      {
        path: 'results/verification',
        canMatch: [permissionGuard(PERM.resultsView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.results.title', link: ['/results/verification'] }],
        }),
        loadComponent: () =>
          import('./modules/results/verification-page').then((m) => m.VerificationPage),
      },
      {
        // Cultures on the bench: day by day, from plating to the final result.
        path: 'cultures',
        canMatch: [permissionGuard(PERM.resultsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.cultures.title', link: ['/cultures'] }] }),
        loadComponent: () => import('./modules/microbiology/cultures/cultures-page').then((m) => m.CulturesPage),
      },
      {
        // The laboratory's suggestions to the platform, and where each stands (every user; the header's menu).
        path: 'suggestions',
        data: pageHead({
          crumbs: [{ labelKey: 'lis.suggestions.title', link: ['/suggestions'] }],
        }),
        loadComponent: () => import('./modules/suggestions/suggestions-page').then((m) => m.SuggestionsPage),
      },
      {
        // Home visits patients booked on the laboratory's page — answered by reception.
        path: 'home-visits',
        canMatch: [permissionGuard(PERM.visitsView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.homeVisits.title', link: ['/home-visits'] }],
        }),
        loadComponent: () => import('./modules/home-visits/home-visits-page').then((m) => m.HomeVisitsPage),
      },
      {
        path: 'critical-alerts',
        canMatch: [permissionGuard(PERM.criticalAlertsView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.alerts.title', link: ['/critical-alerts'] }],
        }),
        loadComponent: () =>
          import('./modules/critical-alerts/critical-alerts-page').then(
            (m) => m.CriticalAlertsPage,
          ),
      },
      {
        // The printed report: its own chrome, so it declares no head.
        path: 'reports/visits/:visitId',
        canMatch: [permissionGuard(PERM.labReportsView)],
        // A trail back to the visits it was opened from. It used to have none —
        // Print on a visit landed here with no way back but the browser's.
        data: pageHead({
          crumbs: [VISITS_CRUMB, { labelKey: 'lis.reports.title' }],
        }),
        loadComponent: () =>
          import('./modules/reports/visit-report/visit-report-page').then((m) => m.VisitReportPage),
      },

      // ----- catalogue ---------------------------------------------------------
      {
        path: 'test-categories',
        canMatch: [permissionGuard(PERM.testCategoriesView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.categories.title', link: ['/test-categories'] }],
        }),
        loadComponent: () =>
          import('./modules/test-catalog/categories/categories-page').then((m) => m.CategoriesPage),
      },
      {
        path: 'test-definitions',
        canMatch: [permissionGuard(PERM.testDefinitionsView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.tests.title', link: ['/test-definitions'] }],
          // Offered to whoever can put one back; the list itself asks only for VIEW.
          deleted: { link: '/test-definitions/deleted', perm: PERM.testDefinitionsRestore },
        }),
        loadComponent: () =>
          import('./modules/test-catalog/tests/tests-page').then((m) => m.TestsPage),
      },
      {
        // Before any `test-definitions/:id`, or the literal is read as an id.
        path: 'test-definitions/deleted',
        canMatch: [permissionGuard(PERM.testDefinitionsView)],
        data: pageHead({
          crumbs: [
            { labelKey: 'lis.tests.title', link: ['/test-definitions'] },
            { labelKey: 'common.deletedRecords' },
          ],
        }),
        loadComponent: () =>
          import('./modules/test-catalog/tests/deleted-tests-page').then((m) => m.DeletedTestsPage),
      },
      {
        path: 'test-groups',
        canMatch: [permissionGuard(PERM.testGroupsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.groups.title', link: ['/test-groups'] }] }),
        loadComponent: () =>
          import('./modules/test-catalog/groups/groups-page').then((m) => m.GroupsPage),
      },
      {
        path: 'price-lists',
        canMatch: [permissionGuard(PERM.priceListsView)],
        data: pageHead({ crumbs: [PRICE_LISTS_CRUMB] }),
        loadComponent: () =>
          import('./modules/test-catalog/price-lists/price-lists-page').then((m) => m.PriceListsPage),
      },
      {
        // Declared before ':id', or a new list would be loaded as one.
        path: 'price-lists/new',
        canMatch: [permissionGuard(PERM.priceListsCreate)],
        data: pageHead({ crumbs: [PRICE_LISTS_CRUMB, { labelKey: 'lis.priceLists.add' }] }),
        loadComponent: () =>
          import('./modules/test-catalog/price-lists/price-list-page').then((m) => m.PriceListPage),
      },
      {
        // A page rather than a dialog: the prices are hundreds of rows, a
        // spreadsheet round trip and a report of what it changed.
        path: 'price-lists/:id',
        canMatch: [permissionGuard(PERM.priceListsView)],
        data: pageHead({ crumbs: [PRICE_LISTS_CRUMB, { labelKey: 'lis.priceLists.edit' }] }),
        loadComponent: () =>
          import('./modules/test-catalog/price-lists/price-list-page').then((m) => m.PriceListPage),
      },
      {
        // The reusable parameters every analysis draws its columns from.
        path: 'lab-parameters',
        canMatch: [permissionGuard(PERM.labParametersView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.parameters.title', link: ['/lab-parameters'] }],
          deleted: { link: '/lab-parameters/deleted', perm: PERM.labParametersRestore },
        }),
        loadComponent: () =>
          import('./modules/test-catalog/parameters/lab-parameters-page').then((m) => m.LabParametersPage),
      },
      {
        path: 'lab-parameters/deleted',
        canMatch: [permissionGuard(PERM.labParametersView)],
        data: pageHead({
          crumbs: [
            { labelKey: 'lis.parameters.title', link: ['/lab-parameters'] },
            { labelKey: 'common.deletedRecords' },
          ],
        }),
        loadComponent: () =>
          import('./modules/test-catalog/parameters/deleted-parameters-page').then(
            (m) => m.DeletedParametersPage,
          ),
      },
      {
        // Organisms, antibiotics and panels — what a culture is entered from.
        path: 'microbiology',
        canMatch: [permissionGuard(PERM.testDefinitionsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.microbiology.title', link: ['/microbiology'] }] }),
        loadComponent: () => import('./modules/microbiology/microbiology-page').then((m) => m.MicrobiologyPage),
      },
      {
        path: 'reference-profiles',
        canMatch: [permissionGuard(PERM.referenceProfilesView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.referenceProfiles.title', link: ['/reference-profiles'] }],
        }),
        loadComponent: () =>
          import('./modules/reference-profiles/reference-profiles-page').then(
            (m) => m.ReferenceProfilesPage,
          ),
      },
      {
        // The platform's corrections to reference intervals this lab already
        // holds — the import never rewrites them, so they are taken here.
        path: 'catalogue/reference-updates',
        canMatch: [permissionGuard(PERM.catalogueView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.referenceUpdates.title', link: ['/catalogue/reference-updates'] }],
        }),
        loadComponent: () =>
          import('./modules/test-catalog/reference-updates/reference-updates-page').then(
            (m) => m.ReferenceUpdatesPage,
          ),
      },
      {
        path: 'report-templates',
        canMatch: [permissionGuard(PERM.reportTemplatesView)],
        data: pageHead({
          crumbs: [REPORT_TEMPLATES_CRUMB],
          // Offered to whoever can put one back; the list itself asks only for VIEW.
          deleted: { link: '/report-templates/deleted', perm: PERM.reportTemplatesRestore },
        }),
        loadComponent: () =>
          import('./modules/reports/templates/report-templates-page').then((m) => m.ReportTemplatesPage),
      },
      {
        // Before `report-templates/:id`, or the literal is read as an id.
        path: 'report-templates/deleted',
        canMatch: [permissionGuard(PERM.reportTemplatesView)],
        data: pageHead({
          crumbs: [REPORT_TEMPLATES_CRUMB, { labelKey: 'common.deletedRecords' }],
        }),
        loadComponent: () =>
          import('./modules/reports/templates/deleted-report-templates-page').then(
            (m) => m.DeletedReportTemplatesPage,
          ),
      },
      {
        // The lab's letterhead: the header and footer every template prints.
        path: 'report-letterhead',
        canMatch: [permissionGuard(PERM.reportTemplatesView)],
        data: pageHead({
          crumbs: [REPORT_TEMPLATES_CRUMB, { labelKey: 'lis.letterhead.title' }],
        }),
        loadComponent: () =>
          import('./modules/reports/letterhead/letterhead-page').then((m) => m.LetterheadPage),
      },
      {
        // The designer; `new` for a template not saved yet.
        path: 'report-templates/:id',
        canMatch: [permissionGuard(PERM.reportTemplatesView)],
        data: pageHead({
          crumbs: [REPORT_TEMPLATES_CRUMB, { labelKey: 'lis.reportTemplates.designer' }],
        }),
        loadComponent: () =>
          import('./modules/reports/templates/report-template-page').then((m) => m.ReportTemplatePage),
      },

      // ----- reports -----------------------------------------------------------
      // `/analytics`, not `/reports`: that path is the patient's printed result report.
      {
        path: 'analytics',
        canMatch: [permissionGuard(PERM.analyticsView)],
        data: pageHead({ crumbs: [ANALYTICS_CRUMB] }),
        loadComponent: () => import('./modules/analytics/analytics-hub-page').then((m) => m.AnalyticsHubPage),
      },
      // One route per report, each needing ALL of its permissions — `analytics:view`
      // and the view of what it reads — and naming its report for the one page that draws them all.
      ...ANALYTICS_REPORTS.map((report) => ({
        path: `analytics/${report.key}`,
        canMatch: report.permissions.map((key) => permissionGuard(key)),
        data: {
          ...pageHead({
            crumbs: [ANALYTICS_CRUMB, { labelKey: reportTitleKey(report.key), link: ['/analytics', report.key] }],
          }),
          analyticsReport: report.key,
        },
        loadComponent: () =>
          import('./modules/analytics/analytics-report-page').then((m) => m.AnalyticsReportPage),
      })),

      // ----- accounting --------------------------------------------------------
      {
        path: 'invoices',
        canMatch: [permissionGuard(PERM.invoicesView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.invoices.title', link: ['/invoices'] }] }),
        loadComponent: () =>
          import('./modules/accounting/invoices/invoices-page').then((m) => m.InvoicesPage),
      },
      {
        path: 'payments',
        canMatch: [permissionGuard(PERM.paymentsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.payments.title', link: ['/payments'] }] }),
        loadComponent: () =>
          import('./modules/accounting/payments/payments-page').then((m) => m.PaymentsPage),
      },
      {
        path: 'insurance/companies',
        canMatch: [permissionGuard(PERM.insuranceView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.insurance.title', link: ['/insurance/companies'] }],
        }),
        loadComponent: () =>
          import('./modules/accounting/insurance/insurance-companies-page').then(
            (m) => m.InsuranceCompaniesPage,
          ),
      },
      {
        path: 'insurance/claims',
        canMatch: [permissionGuard(PERM.insuranceView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.claims.title', link: ['/insurance/claims'] }],
        }),
        loadComponent: () =>
          import('./modules/accounting/insurance/insurance-claims-page').then(
            (m) => m.InsuranceClaimsPage,
          ),
      },
      {
        path: 'daily-closing',
        canMatch: [permissionGuard(PERM.dailyClosingView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.dailyClosing.title', link: ['/daily-closing'] }],
        }),
        loadComponent: () =>
          import('./modules/accounting/daily-closing/daily-closing-page').then((m) => m.DailyClosingPage),
      },
      {
        // The month's money and the doctors' and assistants' commissions for it.
        path: 'monthly-closing',
        canMatch: [permissionGuard(PERM.monthlyClosingView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.monthlyClosing.title', link: ['/monthly-closing'] }],
        }),
        loadComponent: () =>
          import('./modules/accounting/monthly-closing/monthly-closing-page').then((m) => m.MonthlyClosingPage),
      },
      {
        // What the lab pays out — set against the day's takings in the closing.
        path: 'expenses',
        canMatch: [permissionGuard(PERM.expensesView)],
        data: pageHead({
          crumbs: [EXPENSES_CRUMB],
          // Beside the title rather than in the toolbar, and absent — not
          // disabled — for anyone without the permission to restore.
          deleted: {
            link: '/expenses/deleted',
            perm: PERM.expensesViewDeleted,
            labelKey: 'lis.expenses.deletedTitle',
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/expenses/expenses-page').then((m) => m.ExpensesPage),
      },
      {
        path: 'expenses/categories',
        canMatch: [permissionGuard(PERM.expensesView)],
        data: pageHead({
          crumbs: [
            EXPENSES_CRUMB,
            { labelKey: 'lis.expenseCategories.title', link: ['/expenses/categories'] },
          ],
        }),
        loadComponent: () =>
          import('./modules/accounting/expenses/expense-categories-page').then(
            (m) => m.ExpenseCategoriesPage,
          ),
      },
      {
        // What was spent over a chosen period, and on what.
        path: 'expenses/summary',
        canMatch: [permissionGuard(PERM.expensesView)],
        data: pageHead({
          crumbs: [
            EXPENSES_CRUMB,
            { labelKey: 'lis.expenseSummary.title', link: ['/expenses/summary'] },
          ],
        }),
        loadComponent: () =>
          import('./modules/accounting/expenses/expense-summary-page').then((m) => m.ExpenseSummaryPage),
      },
      {
        path: 'expenses/deleted',
        canMatch: [permissionGuard(PERM.expensesViewDeleted)],
        data: pageHead({
          crumbs: [
            EXPENSES_CRUMB,
            { labelKey: 'lis.expenses.deletedTitle', link: ['/expenses/deleted'] },
          ],
        }),
        loadComponent: () =>
          import('./modules/accounting/expenses/expenses-deleted-page').then((m) => m.ExpensesDeletedPage),
      },
      {
        // Who the lab buys from. A directory, not a ledger: what was spent with
        // a supplier is worked out from its expenses, on its own page.
        path: 'suppliers',
        canMatch: [permissionGuard(PERM.suppliersView)],
        data: pageHead({
          crumbs: [SUPPLIERS_CRUMB],
          deleted: {
            link: '/suppliers/deleted',
            perm: PERM.suppliersViewDeleted,
            labelKey: 'lis.suppliers.deletedTitle',
          },
        }),
        loadComponent: () => import('./modules/suppliers/suppliers-page').then((m) => m.SuppliersPage),
      },
      {
        // Before `suppliers/:id`, or the literal is read as an id.
        path: 'suppliers/deleted',
        canMatch: [permissionGuard(PERM.suppliersViewDeleted)],
        data: pageHead({
          crumbs: [
            SUPPLIERS_CRUMB,
            { labelKey: 'lis.suppliers.deletedTitle', link: ['/suppliers/deleted'] },
          ],
        }),
        loadComponent: () =>
          import('./modules/suppliers/suppliers-deleted-page').then((m) => m.SuppliersDeletedPage),
      },
      {
        // One supplier and what was spent with it. The trail stops at the list:
        // the page names the supplier itself once it has loaded (`dynamicLabel`).
        path: 'suppliers/:id',
        canMatch: [permissionGuard(PERM.suppliersView)],
        data: pageHead({ crumbs: [SUPPLIERS_CRUMB] }),
        loadComponent: () =>
          import('./modules/suppliers/supplier-detail-page').then((m) => m.SupplierDetailPage),
      },
      {
        // What the lab OWES its suppliers — bills, paid off by expenses.
        path: 'supplier-bills',
        canMatch: [permissionGuard(PERM.supplierBillsView)],
        data: pageHead({
          crumbs: [SUPPLIER_BILLS_CRUMB],
          deleted: {
            link: '/supplier-bills/deleted',
            perm: PERM.supplierBillsViewDeleted,
            labelKey: 'lis.supplierBills.deletedTitle',
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/supplier-bills/supplier-bills-page').then((m) => m.SupplierBillsPage),
      },
      {
        path: 'supplier-bills/deleted',
        canMatch: [permissionGuard(PERM.supplierBillsViewDeleted)],
        data: pageHead({
          crumbs: [SUPPLIER_BILLS_CRUMB, { labelKey: 'lis.supplierBills.deletedTitle', link: ['/supplier-bills/deleted'] }],
        }),
        loadComponent: () =>
          import('./modules/accounting/supplier-bills/supplier-bills-deleted-page').then(
            (m) => m.SupplierBillsDeletedPage,
          ),
      },
      {
        // Whether invoices carry tax, and the codes they are billed under.
        path: 'taxes',
        canMatch: [permissionGuard(PERM.taxCodesView)],
        data: pageHead({
          crumbs: [TAXES_CRUMB],
          deleted: {
            link: '/taxes/deleted',
            perm: PERM.taxCodesViewDeleted,
            labelKey: 'lis.taxes.deletedTitle',
          },
        }),
        loadComponent: () => import('./modules/accounting/taxes/taxes-page').then((m) => m.TaxesPage),
      },
      {
        path: 'taxes/deleted',
        canMatch: [permissionGuard(PERM.taxCodesViewDeleted)],
        data: pageHead({
          crumbs: [TAXES_CRUMB, { labelKey: 'lis.taxes.deletedTitle', link: ['/taxes/deleted'] }],
        }),
        loadComponent: () =>
          import('./modules/accounting/taxes/tax-codes-deleted-page').then((m) => m.TaxCodesDeletedPage),
      },

      // ----- administration ----------------------------------------------------
      {
        path: 'users',
        canMatch: [permissionGuard(PERM.usersView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.users.title', link: ['/users'] }] }),
        loadComponent: () => import('./modules/users/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'roles',
        canMatch: [permissionGuard(PERM.rolesView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.roles.title', link: ['/roles'] }] }),
        loadComponent: () => import('./modules/roles/roles-page').then((m) => m.RolesPage),
      },
      {
        path: 'branches',
        canMatch: [permissionGuard(PERM.branchesView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.branches.title', link: ['/branches'] }] }),
        loadComponent: () =>
          import('./modules/branches/branches-page').then((m) => m.BranchesPage),
      },
      {
        // The lab's own identity: what its reports print about it.
        path: 'lab-profile',
        canMatch: [permissionGuard(PERM.labProfileView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.labProfile.title', link: ['/lab-profile'] }],
        }),
        loadComponent: () =>
          import('./modules/lab-profile/lab-profile-page').then((m) => m.LabProfilePage),
      },
      {
        // The lab's own page on the internet, <service code>.spacea.dev.
        path: 'lab-site',
        canMatch: [permissionGuard(PERM.labProfileView)],
        data: pageHead({
          crumbs: [{ labelKey: 'lis.labSite.title', link: ['/lab-site'] }],
        }),
        loadComponent: () =>
          import('./modules/lab-site/lab-site-page').then((m) => m.LabSitePage),
      },
      {
        // How the laboratory runs its visits: steps it skips, what goes out before approval, what prints on save.
        path: 'visit-settings',
        canMatch: [permissionGuard(PERM.labProfileView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.visitSettings.title', link: ['/visit-settings'] }] }),
        loadComponent: () => import('./modules/visit-settings/visit-settings-page').then((m) => m.VisitSettingsPage),
      },
      {
        // The lab's patients reading their own results online: the switches, and their sign-in page.
        path: 'online-results',
        canMatch: [permissionGuard(PERM.labProfileView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.onlineResults.title', link: ['/online-results'] }] }),
        loadComponent: () =>
          import('./modules/patient-access/settings/online-results-page').then((m) => m.OnlineResultsPage),
      },
      {
        // A new laboratory's history, restored from its old system.
        path: 'data-restore',
        canMatch: [permissionGuard(PERM.dataRestoreView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.dataRestore.title', link: ['/data-restore'] }] }),
        loadComponent: () => import('./modules/data-restore/data-restore-page').then((m) => m.DataRestorePage),
      },
      {
        // An offline laboratory's licence. In the cloud there is no such page:
        // the server answers 404 and the menu never offers it.
        path: 'license',
        canMatch: [permissionGuard(PERM.labProfileView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.license.title', link: ['/license'] }] }),
        loadComponent: () => import('./modules/license/license-page').then((m) => m.LicensePage),
      },
      {
        // Moving an offline laboratory online, step by step. Offline only, like
        // the licence: in the cloud the server has no such routes.
        path: 'move-online',
        canMatch: [permissionGuard(PERM.labProfileUpdate)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.moveOnline.title', link: ['/move-online'] }] }),
        loadComponent: () => import('./modules/move-online/move-online-page').then((m) => m.MoveOnlinePage),
      },
      {
        // This PC in the desktop app: its analyser connector, the laboratory
        // server on it, the PCs paired with it, what it is. Only where the
        // desktop app's bridge exists (D21) — never in a browser. No permission:
        // like the settings window it replaces, it is for whoever is at this PC.
        path: 'this-pc',
        canMatch: [desktopGuard],
        data: pageHead({ crumbs: [{ labelKey: 'lis.thisPc.title', link: ['/this-pc'] }] }),
        loadComponent: () => import('./modules/this-pc/this-pc-page').then((m) => m.ThisPcPage),
      },
      {
        // Every send, newest first.
        // The plan feature (`integrations.whatsapp`) is deliberately NOT a route
        // guard: the menu hides the entry, the server answers 402 and the page
        // shows it — a guard fed by a failed `/init` would lock out a lab that paid.
        path: 'whatsapp/messages',
        canMatch: [permissionGuard(PERM.whatsappView)],
        data: pageHead({
          crumbs: [WHATSAPP_CRUMB, { labelKey: 'lis.whatsapp.log.title', link: ['/whatsapp/messages'] }],
        }),
        loadComponent: () =>
          import('./modules/whatsapp/messages/whatsapp-messages-page').then(
            (m) => m.WhatsappMessagesPage,
          ),
      },
      {
        // The lab's own number: link it, word the message, send a test.
        path: 'whatsapp',
        canMatch: [permissionGuard(PERM.whatsappView)],
        data: pageHead({ crumbs: [WHATSAPP_CRUMB] }),
        loadComponent: () =>
          import('./modules/whatsapp/settings/whatsapp-settings-page').then(
            (m) => m.WhatsappSettingsPage,
          ),
      },
      {
        // The laboratory's AI: its providers and keys, its preferences, Try, usage.
        path: 'ai',
        canMatch: [permissionGuard(PERM.aiView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.ai.title', link: ['/ai'] }] }),
        loadComponent: () => import('./modules/ai/ai-page').then((m) => m.AiPage),
      },
      {
        // D37: the branches' copies of the laboratory, and what an outage left changed on both sides.
        path: 'working-offline',
        canMatch: [permissionGuard(PERM.branchCopiesView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.copy.page.title', link: ['/working-offline'] }] }),
        loadComponent: () => import('./modules/working-offline/working-offline-page').then((m) => m.WorkingOfflinePage),
      },
      {
        // D40: an offline laboratory's main server — the same `/branch-copies`, its branches' own servers.
        path: 'branch-servers',
        canMatch: [permissionGuard(PERM.branchCopiesView)],
        data: { ...pageHead({ crumbs: [{ labelKey: 'lis.branchServer.page.title', link: ['/branch-servers'] }] }), branchServers: true },
        loadComponent: () => import('./modules/working-offline/working-offline-page').then((m) => m.WorkingOfflinePage),
      },
      // Analyser connection. The plan feature is not a route guard (see WhatsApp above).
      {
        path: 'instruments',
        canMatch: [permissionGuard(PERM.instrumentsView)],
        data: pageHead({ crumbs: [INSTRUMENTS_CRUMB] }),
        loadComponent: () => import('./modules/instruments/instruments-page').then((m) => m.InstrumentsPage),
      },
      {
        path: 'instruments/:id/mappings',
        canMatch: [permissionGuard(PERM.instrumentsView)],
        data: pageHead({
          crumbs: [INSTRUMENTS_CRUMB, { labelKey: 'lis.instruments.mapping.title', link: [] }],
        }),
        loadComponent: () =>
          import('./modules/instruments/instrument-mappings-page').then((m) => m.InstrumentMappingsPage),
      },
      {
        path: 'instrument-connectors',
        canMatch: [permissionGuard(PERM.instrumentsView)],
        data: pageHead({
          crumbs: [INSTRUMENTS_CRUMB, { labelKey: 'lis.instruments.connectors', link: ['/instrument-connectors'] }],
        }),
        loadComponent: () => import('./modules/instruments/connectors-page').then((m) => m.ConnectorsPage),
      },
      {
        path: 'instrument-messages',
        canMatch: [permissionGuard(PERM.instrumentMessagesView)],
        data: pageHead({
          crumbs: [INSTRUMENTS_CRUMB, { labelKey: 'lis.instruments.messages', link: ['/instrument-messages'] }],
        }),
        loadComponent: () =>
          import('./modules/instruments/instrument-messages-page').then((m) => m.InstrumentMessagesPage),
      },
      {
        path: 'logs',
        canMatch: [permissionGuard(PERM.auditLogsView)],
        data: pageHead({ crumbs: [{ labelKey: 'lis.logs.title', link: ['/logs'] }] }),
        loadComponent: () =>
          import('./modules/audit-log/audit-log-page').then((m) => m.AuditLogPage),
      },
      {
        // Self-scoped: every signed-in user has their own export jobs.
        path: 'exports',
        data: pageHead({ crumbs: [{ labelKey: 'lis.exports.title', link: ['/exports'] }] }),
        loadComponent: () =>
          import('./modules/exports/exports-page').then((m) => m.ExportsPage),
      },

      {
        // The platform's release notes, every one there has been. Any signed-in user.
        path: 'updates',
        data: pageHead({ crumbs: [{ labelKey: 'lis.releaseNotes.pageTitle', link: ['/updates'] }] }),
        loadComponent: () => import('./modules/updates/updates-page').then((m) => m.UpdatesPage),
      },

      { path: 'icon', component: IconViewer },

      // Where a failed permission guard lands.
      {
        path: 'forbidden',
        loadComponent: () => import('@space/ui').then((m) => m.NoPer),
      },
    ],
  },
  // Anything else: home when signed in — where `authGuard` sends a visitor to
  // the login screen instead. Without this an unknown URL matched no route at
  // all and left a blank page with a router error in the console.
  { path: '**', redirectTo: '' },
]);
