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

  /** The lab's own profile: logo, contacts, signatures — what reports print. */
  labProfileView: 'lab-profile:view',
  labProfileUpdate: 'lab-profile:update',

  // ----- lab ------------------------------------------------------------------
  /** The landing page's charts. Only the door: each block also needs its own module's view. */
  dashboardView: 'dashboard:view',
  /**
   * The reports (`/analytics`). Only the door, like the dashboard: each report
   * also needs the view of what it reads. `export` offers the download menu.
   */
  analyticsView: 'analytics:view',
  analyticsExport: 'analytics:export',

  patientsView: 'patients:view',
  patientsCreate: 'patients:create',
  patientsUpdate: 'patients:update',
  patientsDelete: 'patients:delete',
  patientsHardDelete: 'patients:hard_delete',
  patientsRestore: 'patients:restore',
  patientsViewDeleted: 'patients:view_deleted',
  patientsExport: 'patients:export',
  patientsViewAll: 'patients:view_all',
  /** Folding duplicate files into one (`/merge/patients`) — their visits, results and money move; the others are deleted for good. */
  patientsMerge: 'patients:merge',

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
  testDefinitionsHardDelete: 'test-definitions:hard_delete',
  testDefinitionsExport: 'test-definitions:export',
  testDefinitionsViewAll: 'test-definitions:view_all',

  testGroupsView: 'test-groups:view',
  testGroupsCreate: 'test-groups:create',
  testGroupsUpdate: 'test-groups:update',
  testGroupsDelete: 'test-groups:delete',
  testGroupsRestore: 'test-groups:restore',

  // The reusable parameter catalogue. Separate from test-definitions on purpose:
  // editing Haemoglobin's intervals changes how every analysis reporting it
  // flags, which is a bigger grant than editing one analysis's layout.
  labParametersView: 'lab-parameters:view',
  labParametersCreate: 'lab-parameters:create',
  labParametersUpdate: 'lab-parameters:update',
  labParametersDelete: 'lab-parameters:delete',
  labParametersRestore: 'lab-parameters:restore',
  labParametersHardDelete: 'lab-parameters:hard_delete',
  labParametersExport: 'lab-parameters:export',

  // Pulling the platform catalogue into this laboratory. A bigger grant than
  // creating one test: an import writes categories, tests, parameters, profiles
  // and price-list rows in one call.
  catalogueView: 'catalogue:view',
  catalogueImport: 'catalogue:import',

  // A new laboratory's history, restored from its old system (`/data-restore`).
  dataRestoreView: 'data-restore:view',
  dataRestoreImport: 'data-restore:import',

  priceListsView: 'price-lists:view',
  priceListsCreate: 'price-lists:create',
  priceListsUpdate: 'price-lists:update',
  priceListsDelete: 'price-lists:delete',
  priceListsRestore: 'price-lists:restore',

  visitsView: 'visits:view',
  visitsCreate: 'visits:create',
  visitsUpdate: 'visits:update',
  /** Cancels a visit and its invoice — `PATCH /visits/:id/cancel`. */
  visitsCancel: 'visits:delete',
  visitsExport: 'visits:export',
  visitsViewAll: 'visits:view_all',

  // The doctors who refer patients. A visit can still register one by a typed
  // name without these — that write belongs to the visit.
  doctorsView: 'doctors:view',
  doctorsCreate: 'doctors:create',
  doctorsUpdate: 'doctors:update',
  doctorsDelete: 'doctors:delete',
  doctorsRestore: 'doctors:restore',
  doctorsViewDeleted: 'doctors:view_deleted',
  /** Folding duplicate doctors into one (`/merge/doctors`) — their visits name the doctor kept. */
  doctorsMerge: 'doctors:merge',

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
  /** Print, save or send the report of a visit still owing money — without it the server refuses (2026-12-09). */
  labReportsReleaseUnpaid: 'lab-reports:release_unpaid',

  // ----- accounting -----------------------------------------------------------
  invoicesView: 'invoices:view',
  invoicesUpdate: 'invoices:update',

  paymentsView: 'payments:view',
  paymentsCreate: 'payments:create',
  /** Cancels a payment — `PATCH /payments/:id/cancel`. */
  paymentsCancel: 'payments:delete',

  insuranceView: 'insurance:view',
  insuranceCreate: 'insurance:create',
  insuranceUpdate: 'insurance:update',
  insuranceDelete: 'insurance:delete',
  insuranceRestore: 'insurance:restore',

  dailyClosingView: 'daily-closing:view',
  dailyClosingCreate: 'daily-closing:create',

  // The month's money, and the doctors' and assistants' commissions for it. Paying
  // one records an expense, so it needs `monthlyClosingUpdate` and `expensesCreate`.
  monthlyClosingView: 'monthly-closing:view',
  monthlyClosingCreate: 'monthly-closing:create',
  monthlyClosingUpdate: 'monthly-closing:update',

  // Expenses and their categories share one module.
  expensesView: 'expenses:view',
  expensesCreate: 'expenses:create',
  expensesUpdate: 'expenses:update',
  expensesDelete: 'expenses:delete',
  expensesRestore: 'expenses:restore',
  expensesViewDeleted: 'expenses:view_deleted',
  expensesExport: 'expenses:export',

  // The supplier directory. `view` is also what an expense's supplier picker
  // reads (the lookup); the per-supplier summary needs `expenses:view` too.
  suppliersView: 'suppliers:view',
  suppliersCreate: 'suppliers:create',
  suppliersUpdate: 'suppliers:update',
  suppliersDelete: 'suppliers:delete',
  suppliersRestore: 'suppliers:restore',
  suppliersViewDeleted: 'suppliers:view_deleted',

  // What is owed to suppliers. Paying a bill RECORDS AN EXPENSE: it needs
  // `supplierBillsUpdate` and `expensesCreate` together.
  supplierBillsView: 'supplier-bills:view',
  supplierBillsCreate: 'supplier-bills:create',
  supplierBillsUpdate: 'supplier-bills:update',
  supplierBillsDelete: 'supplier-bills:delete',
  supplierBillsRestore: 'supplier-bills:restore',
  supplierBillsViewDeleted: 'supplier-bills:view_deleted',

  // The tax codes AND the lab's tax settings: `update` also switches tax on.
  taxCodesView: 'tax-codes:view',
  taxCodesCreate: 'tax-codes:create',
  taxCodesUpdate: 'tax-codes:update',
  taxCodesDelete: 'tax-codes:delete',
  taxCodesRestore: 'tax-codes:restore',
  taxCodesViewDeleted: 'tax-codes:view_deleted',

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

  // ----- integrations ---------------------------------------------------------
  // The lab's own WhatsApp number. Also gated on the plan feature
  // `integrations.whatsapp` (FEATURE.whatsapp) — both must pass.
  /** Link status and the send log (the ✓✓ trail). */
  whatsappView: 'whatsapp:view',
  /** Send a result, or a test message. */
  whatsappCreate: 'whatsapp:create',
  /** The message wording and the switches. */
  whatsappUpdate: 'whatsapp:update',
  /** Link or unlink the number — a QR scan, a physical act on a phone. */
  whatsappCommand: 'whatsapp:command',

  // AI (lab API `modules/ai`): the laboratory's own providers and keys. No plan feature.
  /** The connections (never a key), the preferences, the usage. */
  aiView: 'ai:view',
  /** Ask the AI: the Try box, and every AI feature. */
  aiCreate: 'ai:create',
  /** Add, change or remove a connection; the preferences. */
  aiUpdate: 'ai:update',
  /** Test a connection. */
  aiTest: 'ai:test',

  // Working without internet (lab API `copy/cloud`, D37): the branches' copies of the laboratory.
  /** The copies, and what an outage left changed on both sides. */
  branchCopiesView: 'branch_copies:view',
  /** Keep a copy on a PC (register it). */
  branchCopiesCreate: 'branch_copies:create',
  /** Settle a row changed on both sides. */
  branchCopiesUpdate: 'branch_copies:update',
  /** Remove a copy: it stops following, and is refused by the cloud. */
  branchCopiesDelete: 'branch_copies:delete',

  // Analyser connection. Also gated on the plan feature `integrations.instruments`.
  /** The analysers, their code tables, and the connectors that hold their links. */
  instrumentsView: 'instruments:view',
  instrumentsCreate: 'instruments:create',
  /** Edit an analyser or its code table — and issue a connector a new key. */
  instrumentsUpdate: 'instruments:update',
  instrumentsDelete: 'instruments:delete',
  instrumentsRestore: 'instruments:restore',
  instrumentsViewDeleted: 'instruments:view_deleted',
  /** What the analysers sent: the log and the inbox. */
  instrumentMessagesView: 'instrument_messages:view',
  /** Assign, retry or dismiss what the inbox holds. */
  instrumentMessagesUpdate: 'instrument_messages:update',

  // ----- documents ------------------------------------------------------------
  exportsViewAll: 'exports:view_all',
} as const;

export type PermKey = (typeof PERM)[keyof typeof PERM];
