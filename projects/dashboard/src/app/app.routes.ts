import { Routes } from '@angular/router';
import { permissionGuard } from '@space-core-permissions';

import { Blank } from './core/layout/blank/blank';
import { Dashboard } from './core/layout/dashboard/dashboard';
import { PERM } from './core/permissions/perm-keys';
import { Login } from './modules/auth/login/login';
import { IconViewer } from './modules/icon/test';

/**
 * Lab routes, grouped the way the work flows (API guide section 11).
 *
 * Every screen is lazy-loaded and gated by the permission its endpoints
 * require — the guard only hides the route, the server re-checks each call.
 */
export const routes: Routes = [
  {
    path: '',
    component: Dashboard,
    children: [
      // The lab landing screen. No permission guard: every signed-in user gets
      // it, and each tile hides itself when its own permission is missing.
      {
        path: '',
        loadComponent: () => import('./modules/home/home-page').then((m) => m.HomePage),
      },


      // ----- lab ---------------------------------------------------------------
      {
        path: 'patients',
        canMatch: [permissionGuard(PERM.patientsView)],
        loadComponent: () =>
          import('./modules/patients/patients-page').then((m) => m.PatientsPage),
      },
      {
        path: 'visits',
        canMatch: [permissionGuard(PERM.visitsView)],
        loadComponent: () => import('./modules/visits/visits-page').then((m) => m.VisitsPage),
      },
      {
        path: 'visits/:id',
        canMatch: [permissionGuard(PERM.visitsView)],
        loadComponent: () =>
          import('./modules/visits/visit-detail-page').then((m) => m.VisitDetailPage),
      },
      {
        // Result entry starts from a visit, so this is the worklist that leads there.
        path: 'results/entry',
        redirectTo: 'visits',
        pathMatch: 'full',
      },
      {
        path: 'results/verification',
        canMatch: [permissionGuard(PERM.resultsView)],
        loadComponent: () =>
          import('./modules/results/verification-page').then((m) => m.VerificationPage),
      },
      {
        path: 'critical-alerts',
        canMatch: [permissionGuard(PERM.criticalAlertsView)],
        loadComponent: () =>
          import('./modules/critical-alerts/critical-alerts-page').then(
            (m) => m.CriticalAlertsPage,
          ),
      },
      {
        path: 'reports/visits/:visitId',
        canMatch: [permissionGuard(PERM.labReportsView)],
        loadComponent: () =>
          import('./modules/reports/visit-report-page').then((m) => m.VisitReportPage),
      },

      // ----- catalogue ---------------------------------------------------------
      {
        path: 'test-categories',
        canMatch: [permissionGuard(PERM.testCategoriesView)],
        loadComponent: () =>
          import('./modules/test-catalog/categories-page').then((m) => m.CategoriesPage),
      },
      {
        path: 'test-definitions',
        canMatch: [permissionGuard(PERM.testDefinitionsView)],
        loadComponent: () =>
          import('./modules/test-catalog/tests-page').then((m) => m.TestsPage),
      },
      {
        path: 'price-lists',
        canMatch: [permissionGuard(PERM.priceListsView)],
        loadComponent: () =>
          import('./modules/test-catalog/price-lists-page').then((m) => m.PriceListsPage),
      },
      {
        path: 'reference-profiles',
        canMatch: [permissionGuard(PERM.referenceProfilesView)],
        loadComponent: () =>
          import('./modules/reference-profiles/reference-profiles-page').then(
            (m) => m.ReferenceProfilesPage,
          ),
      },
      {
        path: 'report-templates',
        canMatch: [permissionGuard(PERM.reportTemplatesView)],
        loadComponent: () =>
          import('./modules/reports/report-templates-page').then((m) => m.ReportTemplatesPage),
      },

      // ----- accounting --------------------------------------------------------
      {
        path: 'invoices',
        canMatch: [permissionGuard(PERM.invoicesView)],
        loadComponent: () =>
          import('./modules/accounting/invoices-page').then((m) => m.InvoicesPage),
      },
      {
        path: 'payments',
        canMatch: [permissionGuard(PERM.paymentsView)],
        loadComponent: () =>
          import('./modules/accounting/payments-page').then((m) => m.PaymentsPage),
      },
      {
        path: 'insurance/companies',
        canMatch: [permissionGuard(PERM.insuranceView)],
        loadComponent: () =>
          import('./modules/accounting/insurance-companies-page').then(
            (m) => m.InsuranceCompaniesPage,
          ),
      },
      {
        path: 'insurance/claims',
        canMatch: [permissionGuard(PERM.insuranceView)],
        loadComponent: () =>
          import('./modules/accounting/insurance-claims-page').then(
            (m) => m.InsuranceClaimsPage,
          ),
      },
      {
        path: 'daily-closing',
        canMatch: [permissionGuard(PERM.dailyClosingView)],
        loadComponent: () =>
          import('./modules/accounting/daily-closing-page').then((m) => m.DailyClosingPage),
      },

      // ----- administration ----------------------------------------------------
      {
        path: 'users',
        canMatch: [permissionGuard(PERM.usersView)],
        loadComponent: () => import('./modules/users/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'roles',
        canMatch: [permissionGuard(PERM.rolesView)],
        loadComponent: () => import('./modules/roles/roles-page').then((m) => m.RolesPage),
      },
      {
        path: 'branches',
        canMatch: [permissionGuard(PERM.branchesView)],
        loadComponent: () =>
          import('./modules/branches/branches-page').then((m) => m.BranchesPage),
      },
      {
        path: 'logs',
        canMatch: [permissionGuard(PERM.auditLogsView)],
        loadComponent: () =>
          import('./modules/audit-log/audit-log-page').then((m) => m.AuditLogPage),
      },
      {
        // Self-scoped: every signed-in user has their own export jobs.
        path: 'exports',
        loadComponent: () =>
          import('./modules/exports/exports-page').then((m) => m.ExportsPage),
      },

      { path: 'icon', component: IconViewer },

      // Where a failed permission guard lands.
      {
        path: 'forbidden',
        loadComponent: () => import('@space-ui/ui').then((m) => m.NoPer),
      },
    ],
  },
  {
    path: 'auth',
    component: Blank,
    children: [{ path: 'login', component: Login }],
  },
];
