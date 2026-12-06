/**
 * The platform-operator permission catalogue — `ADMIN_PERMISSIONS` in
 * `libs/common/src/constants/permissions.enum.ts`.
 *
 * Every permission is `<module>:<action>`. These constants are the only place
 * the raw strings appear: `*appHasPerm`, the route guards and the toolbar
 * actions reference `PERM.*`, so a renamed action is a compile error rather than
 * a silently hidden button.
 *
 * This is a DIFFERENT catalogue from the tenant app's. Admin roles can only ever
 * be granted codes from this list — the server enum-checks them against
 * `ADMIN_PERMISSION_CODES` and rejects a tenant code with `422`.
 */
export const PERM = {
  // ----- tenants --------------------------------------------------------------
  tenantsView: 'tenants:view',
  tenantsCreate: 'tenants:create',
  tenantsUpdate: 'tenants:update',
  tenantsDelete: 'tenants:delete',
  tenantsRestore: 'tenants:restore',
  tenantsViewDeleted: 'tenants:view_deleted',
  /** Wiping a customer's data — separate from delete, which RESTORE undoes. */
  tenantsPurge: 'tenants:hard_delete',

  // ----- offline licences -----------------------------------------------------
  // Its own module: issuing GRANTS paid entitlements to a server the platform
  // cannot reach again, so editing customers must not imply it.
  licencesView: 'licences:view',
  licencesCreate: 'licences:create',

  // ----- the platform's servers -----------------------------------------------
  // View only, and its own module: the status page names internal addresses,
  // versions and capacity (admin `GET /system/status`).
  systemView: 'system:view',

  // ----- the desktop app as published ------------------------------------------
  // `create` is telling every customer a new version is out: a notification in
  // each of their users' bells, which cannot be taken back (admin `/desktop-releases`).
  desktopReleasesView: 'desktop-releases:view',
  desktopReleasesCreate: 'desktop-releases:create',
  // What's new for the laboratories. CREATE drafts AND publishes — publishing creates a row in every lab user's bell.
  releaseNotesView: 'release-notes:view',
  releaseNotesCreate: 'release-notes:create',
  releaseNotesUpdate: 'release-notes:update',
  releaseNotesDelete: 'release-notes:delete',
  // What failed at the customers (the platform's error reports); update = resolve / ignore.
  errorReportsView: 'error-reports:view',
  errorReportsUpdate: 'error-reports:update',
  // Demo requests from the landing (spacea.dev); update = follow one up.
  siteLeadsView: 'site-leads:view',
  siteLeadsUpdate: 'site-leads:update',
  siteLeadsDelete: 'site-leads:delete',
  // The people we reach out to (`/prospects`); VIEW covers the sales analysis too.
  prospectsView: 'prospects:view',
  prospectsCreate: 'prospects:create',
  prospectsUpdate: 'prospects:update',
  prospectsDelete: 'prospects:delete',
  // The PLATFORM's WhatsApp number (`/whatsapp`) — not a laboratory's. create = send (also mark a chat
  // read, save its person as a prospect, set them aside); command = link / unlink the number.
  whatsappView: 'whatsapp:view',
  whatsappCreate: 'whatsapp:create',
  whatsappCommand: 'whatsapp:command',

  // ----- platform operators ---------------------------------------------------
  adminsView: 'admins:view',
  adminsCreate: 'admins:create',
  adminsUpdate: 'admins:update',
  adminsDelete: 'admins:delete',
  adminsHardDelete: 'admins:hard_delete',
  adminsRestore: 'admins:restore',
  adminsViewDeleted: 'admins:view_deleted',

  adminRolesView: 'admin-roles:view',
  adminRolesCreate: 'admin-roles:create',
  adminRolesUpdate: 'admin-roles:update',
  adminRolesDelete: 'admin-roles:delete',
  adminRolesHardDelete: 'admin-roles:hard_delete',
  adminRolesRestore: 'admin-roles:restore',
  adminRolesViewDeleted: 'admin-roles:view_deleted',

  // ----- packages & subscriptions ---------------------------------------------
  // One module code (`plans`) guards the whole billing surface: the plan
  // catalogue, a laboratory's subscription, and the platform invoices that move
  // its period. `plans:update` is what confirms a payment.
  plansView: 'plans:view',
  plansCreate: 'plans:create',
  plansUpdate: 'plans:update',
  plansDelete: 'plans:delete',
  plansRestore: 'plans:restore',

  // ----- the platform catalogue template ---------------------------------------
  // Categories, reference profiles, tests and their parameters share one code:
  // they are edited together, and there is no meaningful operator who may edit a
  // test but not the category it sits in. `import` is the push-into-a-lab action.
  catalogueView: 'catalogue-templates:view',
  catalogueCreate: 'catalogue-templates:create',
  catalogueUpdate: 'catalogue-templates:update',
  catalogueDelete: 'catalogue-templates:delete',
  catalogueRestore: 'catalogue-templates:restore',
  catalogueHardDelete: 'catalogue-templates:hard_delete',
  catalogueImport: 'catalogue-templates:import',
} as const;

export type PermKey = (typeof PERM)[keyof typeof PERM];
