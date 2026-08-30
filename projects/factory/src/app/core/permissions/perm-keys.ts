/**
 * The factory ERP permission catalogue — `ERP_PERMISSIONS` in
 * `libs/common/src/constants/erp-permissions.enum.ts`.
 *
 * Every permission is `<module>:<action>`, and every ERP module code is
 * prefixed `erp_` because the collections are. These constants are the only
 * place the raw strings appear: `*appHasPerm`, the route guards and the toolbar
 * actions reference `PERM.*`, so a renamed action is a compile error rather
 * than a silently hidden button.
 *
 * This is a THIRD catalogue, separate from the lab's and the platform's. An ERP
 * role can only ever hold `erp_*` codes — the server enum-checks them against
 * `ERP_PERMISSION_CODES` and rejects a lab code such as `patients:view` with a
 * 422.
 *
 * There is deliberately no `hard_delete`: nothing is destroyed permanently
 * through the ERP API, so no screen offers it.
 */
export const PERM = {
  // ----- factory staff --------------------------------------------------------
  usersView: 'erp_users:view',
  usersCreate: 'erp_users:create',
  usersUpdate: 'erp_users:update',
  usersDelete: 'erp_users:delete',
  usersRestore: 'erp_users:restore',
  usersViewDeleted: 'erp_users:view_deleted',

  // ----- roles ----------------------------------------------------------------
  rolesView: 'erp_roles:view',
  rolesCreate: 'erp_roles:create',
  rolesUpdate: 'erp_roles:update',
  rolesDelete: 'erp_roles:delete',
  rolesRestore: 'erp_roles:restore',
  rolesViewDeleted: 'erp_roles:view_deleted',

  // ----- inventory: units of measure ------------------------------------------
  // Units get their own module code rather than riding on items: every item
  // references one, and changing a unit silently rewrites what every stored
  // quantity means. That is not a privilege the item clerk should inherit.
  unitsView: 'erp_units:view',
  unitsCreate: 'erp_units:create',
  unitsUpdate: 'erp_units:update',
  unitsDelete: 'erp_units:delete',
  unitsRestore: 'erp_units:restore',
  unitsViewDeleted: 'erp_units:view_deleted',

  // ----- inventory: item categories -------------------------------------------
  itemCategoriesView: 'erp_item_categories:view',
  itemCategoriesCreate: 'erp_item_categories:create',
  itemCategoriesUpdate: 'erp_item_categories:update',
  itemCategoriesDelete: 'erp_item_categories:delete',
  itemCategoriesRestore: 'erp_item_categories:restore',
  itemCategoriesViewDeleted: 'erp_item_categories:view_deleted',

  // ----- inventory: items -----------------------------------------------------
  itemsView: 'erp_items:view',
  itemsCreate: 'erp_items:create',
  itemsUpdate: 'erp_items:update',
  itemsDelete: 'erp_items:delete',
  itemsRestore: 'erp_items:restore',
  itemsViewDeleted: 'erp_items:view_deleted',

  // ----- inventory: warehouses ------------------------------------------------
  // `warehousesUpdate` also guards set-default, activate and deactivate — they
  // are ordinary edits of one record, not privileges of their own.
  warehousesView: 'erp_warehouses:view',
  warehousesCreate: 'erp_warehouses:create',
  warehousesUpdate: 'erp_warehouses:update',
  warehousesDelete: 'erp_warehouses:delete',
  warehousesRestore: 'erp_warehouses:restore',
  warehousesViewDeleted: 'erp_warehouses:view_deleted',
  // ===== human resources ======================================================
  // Employees carry salary figures, so a factory routinely grants that module to
  // fewer people than the rest of the area — which is why every HR module has
  // its own codes rather than one blanket `hr:*` grant.

  // ----- organisation ---------------------------------------------------------
  departmentsView: 'erp_departments:view',
  departmentsCreate: 'erp_departments:create',
  departmentsUpdate: 'erp_departments:update',
  departmentsDelete: 'erp_departments:delete',
  departmentsRestore: 'erp_departments:restore',
  departmentsViewDeleted: 'erp_departments:view_deleted',

  sectionsView: 'erp_sections:view',
  sectionsCreate: 'erp_sections:create',
  sectionsUpdate: 'erp_sections:update',
  sectionsDelete: 'erp_sections:delete',
  sectionsRestore: 'erp_sections:restore',
  sectionsViewDeleted: 'erp_sections:view_deleted',

  positionsView: 'erp_positions:view',
  positionsCreate: 'erp_positions:create',
  positionsUpdate: 'erp_positions:update',
  positionsDelete: 'erp_positions:delete',
  positionsRestore: 'erp_positions:restore',
  positionsViewDeleted: 'erp_positions:view_deleted',

  // ----- people ---------------------------------------------------------------
  employeesView: 'erp_employees:view',
  employeesCreate: 'erp_employees:create',
  employeesUpdate: 'erp_employees:update',
  employeesDelete: 'erp_employees:delete',
  employeesRestore: 'erp_employees:restore',
  employeesViewDeleted: 'erp_employees:view_deleted',
} as const;

export type PermKey = (typeof PERM)[keyof typeof PERM];
