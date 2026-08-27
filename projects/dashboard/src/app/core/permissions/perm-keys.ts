/**
 * Space LIS permission catalogue (API guide section 3).
 *
 * Every permission is `<module>:<action>`. These constants are the only place
 * the raw strings appear — `*appHasPerm`, the route guard and the toolbar
 * actions reference `PERM.*` so a renamed action is a compile error rather
 * than a silently hidden button.
 *
 * The map lists exactly the actions each module actually supports; a module
 * with no `delete` row simply has no delete permission to check.
 */
export const PERM = {
  // ----- settings -------------------------------------------------------------
  branchesView: 'branches:view',
  branchesCreate: 'branches:create',
  branchesUpdate: 'branches:update',
  branchesDelete: 'branches:delete',
  branchesRestore: 'branches:restore',

  // ----- lab ------------------------------------------------------------------
  patientsView: 'patients:view',
  patientsCreate: 'patients:create',
  patientsUpdate: 'patients:update',
  patientsDelete: 'patients:delete',
  patientsHardDelete: 'patients:hard_delete',
  patientsRestore: 'patients:restore',
  patientsViewDeleted: 'patients:view_deleted',
  patientsExport: 'patients:export',
  patientsViewAll: 'patients:view_all',

  testCategoriesView: 'test-categories:view',
  testCategoriesCreate: 'test-categories:create',
  testCategoriesUpdate: 'test-categories:update',
  testCategoriesDelete: 'test-categories:delete',
  testCategoriesRestore: 'test-categories:restore',

  testDefinitionsView: 'test-definitions:view',
  testDefinitionsCreate: 'test-definitions:create',
  testDefinitionsUpdate: 'test-definitions:update',
  testDefinitionsDelete: 'test-definitions:delete',
  testDefinitionsRestore: 'test-definitions:restore',
  testDefinitionsExport: 'test-definitions:export',
  testDefinitionsViewAll: 'test-definitions:view_all',

  priceListsView: 'price-lists:view',
  priceListsCreate: 'price-lists:create',
  priceListsUpdate: 'price-lists:update',
  priceListsDelete: 'price-lists:delete',
  priceListsRestore: 'price-lists:restore',

  visitsView: 'visits:view',
  visitsCreate: 'visits:create',
  visitsUpdate: 'visits:update',
  visitsExport: 'visits:export',
  visitsViewAll: 'visits:view_all',

  resultsView: 'results:view',
  resultsCreate: 'results:create',
  resultsUpdate: 'results:update',

  criticalAlertsView: 'critical-alerts:view',
  criticalAlertsUpdate: 'critical-alerts:update',

  referenceProfilesView: 'reference-profiles:view',
  referenceProfilesCreate: 'reference-profiles:create',
  referenceProfilesUpdate: 'reference-profiles:update',
  referenceProfilesDelete: 'reference-profiles:delete',
  referenceProfilesRestore: 'reference-profiles:restore',

  reportTemplatesView: 'report-templates:view',
  reportTemplatesCreate: 'report-templates:create',
  reportTemplatesUpdate: 'report-templates:update',
  reportTemplatesDelete: 'report-templates:delete',
  reportTemplatesRestore: 'report-templates:restore',

  labReportsView: 'lab-reports:view',

  // ----- accounting -----------------------------------------------------------
  invoicesView: 'invoices:view',
  invoicesUpdate: 'invoices:update',

  paymentsView: 'payments:view',
  paymentsCreate: 'payments:create',

  insuranceView: 'insurance:view',
  insuranceCreate: 'insurance:create',
  insuranceUpdate: 'insurance:update',
  insuranceDelete: 'insurance:delete',
  insuranceRestore: 'insurance:restore',

  dailyClosingView: 'daily-closing:view',
  dailyClosingCreate: 'daily-closing:create',

  // ----- administration -------------------------------------------------------
  usersView: 'users:view',
  usersCreate: 'users:create',
  usersUpdate: 'users:update',
  usersDelete: 'users:delete',
  usersHardDelete: 'users:hard_delete',
  usersRestore: 'users:restore',
  usersViewDeleted: 'users:view_deleted',
  usersExport: 'users:export',
  usersViewAll: 'users:view_all',

  rolesView: 'roles:view',
  rolesCreate: 'roles:create',
  rolesUpdate: 'roles:update',
  rolesDelete: 'roles:delete',
  rolesHardDelete: 'roles:hard_delete',
  rolesRestore: 'roles:restore',
  rolesViewDeleted: 'roles:view_deleted',
  rolesExport: 'roles:export',
  rolesViewAll: 'roles:view_all',

  auditLogsView: 'audit_logs:view',
  auditLogsHardDelete: 'audit_logs:hard_delete',

  // ----- documents ------------------------------------------------------------
  exportsViewAll: 'exports:view_all',
} as const;

export type PermKey = (typeof PERM)[keyof typeof PERM];
