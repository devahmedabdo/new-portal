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

  // ----- inventory: the stock ledger -------------------------------------------
  // `post` is deliberately separate from `create`: keying a truck ticket at the
  // weighbridge and committing it to the ledger are routinely two people, so a
  // storekeeper can hold create/update without being able to move a balance.
  // It also guards `reverse`, and every /stock-reports endpoint is guarded by
  // `stockMovementsView` rather than a code of its own — a report is a reading
  // of the movements.
  stockMovementsView: 'erp_stock_movements:view',
  stockMovementsCreate: 'erp_stock_movements:create',
  stockMovementsUpdate: 'erp_stock_movements:update',
  stockMovementsDelete: 'erp_stock_movements:delete',
  stockMovementsRestore: 'erp_stock_movements:restore',
  stockMovementsViewDeleted: 'erp_stock_movements:view_deleted',
  stockMovementsPost: 'erp_stock_movements:post',

  // ----- inventory: lots and reels ---------------------------------------------
  // `update` is what a quality controller needs: `qcStatus` is set through
  // PATCH until phase 5 gives inspections their own module and `approve`.
  stockLotsView: 'erp_stock_lots:view',
  stockLotsCreate: 'erp_stock_lots:create',
  stockLotsUpdate: 'erp_stock_lots:update',
  stockLotsDelete: 'erp_stock_lots:delete',
  stockLotsRestore: 'erp_stock_lots:restore',
  stockLotsViewDeleted: 'erp_stock_lots:view_deleted',

  // ----- purchasing: partners ---------------------------------------------------
  // ONE module for suppliers and customers, because a partner is routinely both
  // in this trade — splitting the grant would mean deciding which half a
  // company is.
  partnersView: 'erp_partners:view',
  partnersCreate: 'erp_partners:create',
  partnersUpdate: 'erp_partners:update',
  partnersDelete: 'erp_partners:delete',
  partnersRestore: 'erp_partners:restore',
  partnersViewDeleted: 'erp_partners:view_deleted',

  // ----- purchasing: purchase orders --------------------------------------------
  // `approve` also guards `cancel`: a receipt may only be booked against an
  // approved order, so approving commits the factory to a price.
  purchaseOrdersView: 'erp_purchase_orders:view',
  purchaseOrdersCreate: 'erp_purchase_orders:create',
  purchaseOrdersUpdate: 'erp_purchase_orders:update',
  purchaseOrdersDelete: 'erp_purchase_orders:delete',
  purchaseOrdersRestore: 'erp_purchase_orders:restore',
  purchaseOrdersViewDeleted: 'erp_purchase_orders:view_deleted',
  purchaseOrdersApprove: 'erp_purchase_orders:approve',

  // ----- purchasing: goods receipts ---------------------------------------------
  // `post` also guards `reverse`: weighing a truck at the gate and committing
  // the load to the ledger are routinely two people.
  goodsReceiptsView: 'erp_goods_receipts:view',
  goodsReceiptsCreate: 'erp_goods_receipts:create',
  goodsReceiptsUpdate: 'erp_goods_receipts:update',
  goodsReceiptsDelete: 'erp_goods_receipts:delete',
  goodsReceiptsRestore: 'erp_goods_receipts:restore',
  goodsReceiptsViewDeleted: 'erp_goods_receipts:view_deleted',
  goodsReceiptsPost: 'erp_goods_receipts:post',

  // ----- manufacturing setup ------------------------------------------------------
  // The process itself is data — `productionStages*` is the grant that lets
  // somebody change what the factory DOES, and `recipesApprove` is the one that
  // releases a formula to every future batch.
  productionLinesView: 'erp_production_lines:view',
  productionLinesCreate: 'erp_production_lines:create',
  productionLinesUpdate: 'erp_production_lines:update',
  productionLinesDelete: 'erp_production_lines:delete',
  productionLinesRestore: 'erp_production_lines:restore',
  productionLinesViewDeleted: 'erp_production_lines:view_deleted',

  machinesView: 'erp_machines:view',
  machinesCreate: 'erp_machines:create',
  machinesUpdate: 'erp_machines:update',
  machinesDelete: 'erp_machines:delete',
  machinesRestore: 'erp_machines:restore',
  machinesViewDeleted: 'erp_machines:view_deleted',

  productionStagesView: 'erp_production_stages:view',
  productionStagesCreate: 'erp_production_stages:create',
  productionStagesUpdate: 'erp_production_stages:update',
  productionStagesDelete: 'erp_production_stages:delete',
  productionStagesRestore: 'erp_production_stages:restore',
  productionStagesViewDeleted: 'erp_production_stages:view_deleted',

  wasteTypesView: 'erp_waste_types:view',
  wasteTypesCreate: 'erp_waste_types:create',
  wasteTypesUpdate: 'erp_waste_types:update',
  wasteTypesDelete: 'erp_waste_types:delete',
  wasteTypesRestore: 'erp_waste_types:restore',
  wasteTypesViewDeleted: 'erp_waste_types:view_deleted',

  qualityParametersView: 'erp_quality_parameters:view',
  qualityParametersCreate: 'erp_quality_parameters:create',
  qualityParametersUpdate: 'erp_quality_parameters:update',
  qualityParametersDelete: 'erp_quality_parameters:delete',
  qualityParametersRestore: 'erp_quality_parameters:restore',
  qualityParametersViewDeleted: 'erp_quality_parameters:view_deleted',

  costComponentsView: 'erp_cost_components:view',
  costComponentsCreate: 'erp_cost_components:create',
  costComponentsUpdate: 'erp_cost_components:update',
  costComponentsDelete: 'erp_cost_components:delete',
  costComponentsRestore: 'erp_cost_components:restore',
  costComponentsViewDeleted: 'erp_cost_components:view_deleted',

  recipesView: 'erp_recipes:view',
  recipesCreate: 'erp_recipes:create',
  recipesUpdate: 'erp_recipes:update',
  recipesDelete: 'erp_recipes:delete',
  recipesRestore: 'erp_recipes:restore',
  recipesViewDeleted: 'erp_recipes:view_deleted',
  recipesApprove: 'erp_recipes:approve',

  // ----- production execution -------------------------------------------------
  // `productionOrdersApprove` guards RELEASE and CANCEL: committing the line to
  // a batch is not the same authority as planning one. `productionRunsPost`
  // guards POST and REVERSE — keying a shift sheet and committing it to the
  // ledger are two acts, and routinely two people.
  productionOrdersView: 'erp_production_orders:view',
  productionOrdersCreate: 'erp_production_orders:create',
  productionOrdersUpdate: 'erp_production_orders:update',
  productionOrdersDelete: 'erp_production_orders:delete',
  productionOrdersRestore: 'erp_production_orders:restore',
  productionOrdersViewDeleted: 'erp_production_orders:view_deleted',
  productionOrdersApprove: 'erp_production_orders:approve',

  productionRunsView: 'erp_production_runs:view',
  productionRunsCreate: 'erp_production_runs:create',
  productionRunsUpdate: 'erp_production_runs:update',
  productionRunsDelete: 'erp_production_runs:delete',
  productionRunsRestore: 'erp_production_runs:restore',
  productionRunsViewDeleted: 'erp_production_runs:view_deleted',
  productionRunsPost: 'erp_production_runs:post',

  // ----- quality control ------------------------------------------------------
  // `qualityInspectionsApprove` completes an inspection, which writes the lot's
  // qcStatus and therefore decides whether a reel may ship. Keying readings and
  // signing off the decision they imply are two acts.
  qualityInspectionsView: 'erp_quality_inspections:view',
  qualityInspectionsCreate: 'erp_quality_inspections:create',
  qualityInspectionsUpdate: 'erp_quality_inspections:update',
  qualityInspectionsDelete: 'erp_quality_inspections:delete',
  qualityInspectionsRestore: 'erp_quality_inspections:restore',
  qualityInspectionsViewDeleted: 'erp_quality_inspections:view_deleted',
  qualityInspectionsApprove: 'erp_quality_inspections:approve',

  qualitySettingsView: 'erp_quality_settings:view',
  qualitySettingsUpdate: 'erp_quality_settings:update',

  // ----- slitting -------------------------------------------------------------
  // A pattern is a catalogue row; a cut is a reel destroyed and rolls created.
  // `cuttingOrdersPost` is the split the journal and the weighbridge make:
  // planning a cut and committing a jumbo to the slitter are two acts, and it
  // guards Reverse for the same reason.
  cuttingPatternsView: 'erp_cutting_patterns:view',
  cuttingPatternsCreate: 'erp_cutting_patterns:create',
  cuttingPatternsUpdate: 'erp_cutting_patterns:update',
  cuttingPatternsDelete: 'erp_cutting_patterns:delete',
  cuttingPatternsRestore: 'erp_cutting_patterns:restore',
  cuttingPatternsViewDeleted: 'erp_cutting_patterns:view_deleted',

  cuttingOrdersView: 'erp_cutting_orders:view',
  cuttingOrdersCreate: 'erp_cutting_orders:create',
  cuttingOrdersUpdate: 'erp_cutting_orders:update',
  cuttingOrdersDelete: 'erp_cutting_orders:delete',
  cuttingOrdersRestore: 'erp_cutting_orders:restore',
  cuttingOrdersViewDeleted: 'erp_cutting_orders:view_deleted',
  cuttingOrdersPost: 'erp_cutting_orders:post',

  // ----- sales, specifications and delivery -----------------------------------
  // Two verbs, deliberately different. `approve` commits the factory to what it
  // will be HELD TO — the customer's tolerances, and an order's price and date.
  // `post` MOVES STOCK. Whoever writes a despatch note is routinely not whoever
  // may send the lorry, and whoever records a complaint is not whoever may take
  // the paper back.
  productSpecsView: 'erp_product_specs:view',
  productSpecsCreate: 'erp_product_specs:create',
  productSpecsUpdate: 'erp_product_specs:update',
  productSpecsDelete: 'erp_product_specs:delete',
  productSpecsRestore: 'erp_product_specs:restore',
  productSpecsViewDeleted: 'erp_product_specs:view_deleted',
  productSpecsApprove: 'erp_product_specs:approve',

  salesOrdersView: 'erp_sales_orders:view',
  salesOrdersCreate: 'erp_sales_orders:create',
  salesOrdersUpdate: 'erp_sales_orders:update',
  salesOrdersDelete: 'erp_sales_orders:delete',
  salesOrdersRestore: 'erp_sales_orders:restore',
  salesOrdersViewDeleted: 'erp_sales_orders:view_deleted',
  salesOrdersApprove: 'erp_sales_orders:approve',

  deliveryNotesView: 'erp_delivery_notes:view',
  deliveryNotesCreate: 'erp_delivery_notes:create',
  deliveryNotesUpdate: 'erp_delivery_notes:update',
  deliveryNotesDelete: 'erp_delivery_notes:delete',
  deliveryNotesRestore: 'erp_delivery_notes:restore',
  deliveryNotesViewDeleted: 'erp_delivery_notes:view_deleted',
  deliveryNotesPost: 'erp_delivery_notes:post',

  salesReturnsView: 'erp_sales_returns:view',
  salesReturnsCreate: 'erp_sales_returns:create',
  salesReturnsUpdate: 'erp_sales_returns:update',
  salesReturnsDelete: 'erp_sales_returns:delete',
  salesReturnsRestore: 'erp_sales_returns:restore',
  salesReturnsViewDeleted: 'erp_sales_returns:view_deleted',
  salesReturnsPost: 'erp_sales_returns:post',

  // ----- costing --------------------------------------------------------------
  // `process` runs the arithmetic and is guarded by `update`; `approve` freezes
  // the figures and has its own verb. Computing a number is not signing it, and
  // whoever presses the first is not necessarily whoever quotes a customer a
  // price from the result.
  costSheetsView: 'erp_cost_sheets:view',
  costSheetsCreate: 'erp_cost_sheets:create',
  costSheetsUpdate: 'erp_cost_sheets:update',
  costSheetsDelete: 'erp_cost_sheets:delete',
  costSheetsRestore: 'erp_cost_sheets:restore',
  costSheetsViewDeleted: 'erp_cost_sheets:view_deleted',
  costSheetsApprove: 'erp_cost_sheets:approve',

  // ----- maintenance: the reason catalogue ------------------------------------
  // ── devices, their profiles, their logs, and the weighbridge ─────────────
  // `test` and `command` are their own verbs, not `update`: testing opens a
  // socket to a machine on the factory floor, and a command can ZERO a scale
  // mid-weighing or STOP a line. Both are things a person does TO the plant,
  // which is a different privilege from editing an address-book row — and
  // `command` in particular has to be grantable to an operator who may not
  // touch a single configuration field.
  devicesView: 'erp_devices:view',
  devicesCreate: 'erp_devices:create',
  devicesUpdate: 'erp_devices:update',
  devicesDelete: 'erp_devices:delete',
  devicesRestore: 'erp_devices:restore',
  devicesViewDeleted: 'erp_devices:view_deleted',
  devicesTest: 'erp_devices:test',
  devicesCommand: 'erp_devices:command',

  // A profile defines what a weight MEANS — the pattern that reads it and
  // the token that says it settled. Separate from the devices themselves,
  // because somebody who may add a scale should not be able to redefine
  // what its readings mean.
  deviceProfilesView: 'erp_device_profiles:view',
  deviceProfilesCreate: 'erp_device_profiles:create',
  deviceProfilesUpdate: 'erp_device_profiles:update',
  deviceProfilesDelete: 'erp_device_profiles:delete',
  deviceProfilesRestore: 'erp_device_profiles:restore',
  deviceProfilesViewDeleted: 'erp_device_profiles:view_deleted',

  // View-only, and that IS the whole catalogue: nothing creates, edits or
  // deletes a device event through the API. They are written by the gateway
  // and expired by Mongo, and a grantable create would let a client
  // fabricate a weight reading and build a ticket on it.
  deviceEventsView: 'erp_device_events:view',

  // `post` closes a ticket, which is the moment the net weight becomes a
  // figure a supplier is paid on. Whoever drives the truck onto the bridge is
  // routinely not whoever signs for the load.
  weighingTicketsView: 'erp_weighing_tickets:view',
  weighingTicketsCreate: 'erp_weighing_tickets:create',
  weighingTicketsUpdate: 'erp_weighing_tickets:update',
  weighingTicketsDelete: 'erp_weighing_tickets:delete',
  weighingTicketsRestore: 'erp_weighing_tickets:restore',
  weighingTicketsViewDeleted: 'erp_weighing_tickets:view_deleted',
  weighingTicketsPost: 'erp_weighing_tickets:post',

  downtimeReasonsView: 'erp_downtime_reasons:view',
  downtimeReasonsCreate: 'erp_downtime_reasons:create',
  downtimeReasonsUpdate: 'erp_downtime_reasons:update',
  downtimeReasonsDelete: 'erp_downtime_reasons:delete',
  downtimeReasonsRestore: 'erp_downtime_reasons:restore',
  downtimeReasonsViewDeleted: 'erp_downtime_reasons:view_deleted',

  // ----- maintenance: stoppages -----------------------------------------------
  // Deliberately no `post` and no `approve`. A stoppage is a MEASUREMENT, not a
  // document somebody commits — gating the record of a machine being down behind
  // a second signature means the shift that cannot get one records nothing, and
  // the measurement must never be the thing that gets skipped.
  //
  // `downtimeEventsUpdate` also guards CLOSING a stoppage: recording the other
  // half of the same measurement is not a privilege of its own, and a separate
  // code would let somebody open one they cannot close.
  //
  // `downtimeEventsView` also guards the three REPORTS. A report is a way of
  // reading the rows it aggregates, so a code of its own could be granted
  // without them, or withheld from somebody who can already read them one by one.
  downtimeEventsView: 'erp_downtime_events:view',
  downtimeEventsCreate: 'erp_downtime_events:create',
  downtimeEventsUpdate: 'erp_downtime_events:update',
  downtimeEventsDelete: 'erp_downtime_events:delete',
  downtimeEventsRestore: 'erp_downtime_events:restore',
  downtimeEventsViewDeleted: 'erp_downtime_events:view_deleted',

  // ----- maintenance: work orders ---------------------------------------------
  // `approve` guards BOTH completion and cancellation: completing issues the
  // spare parts through the stock ledger and, with auto-posting on, writes to
  // the books. Whoever raises a work order is routinely not whoever signs off
  // that it was done — the same split `post` makes in accounting and inventory.
  maintenanceOrdersView: 'erp_maintenance_orders:view',
  maintenanceOrdersCreate: 'erp_maintenance_orders:create',
  maintenanceOrdersUpdate: 'erp_maintenance_orders:update',
  maintenanceOrdersDelete: 'erp_maintenance_orders:delete',
  maintenanceOrdersRestore: 'erp_maintenance_orders:restore',
  maintenanceOrdersViewDeleted: 'erp_maintenance_orders:view_deleted',
  maintenanceOrdersApprove: 'erp_maintenance_orders:approve',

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

  // ----- working patterns ------------------------------------------------------
  // Defining the night shift is configuration; deciding who works it is a
  // staffing decision. Factories rarely give both to the same people, so the
  // two carry separate codes.
  shiftsView: 'erp_shifts:view',
  shiftsCreate: 'erp_shifts:create',
  shiftsUpdate: 'erp_shifts:update',
  shiftsDelete: 'erp_shifts:delete',
  shiftsRestore: 'erp_shifts:restore',
  shiftsViewDeleted: 'erp_shifts:view_deleted',

  // Separate from `erp_shifts:*` on purpose: defining the night shift is
  // configuration, deciding who works it is a staffing decision.
  shiftAssignmentsView: 'erp_shift_assignments:view',
  shiftAssignmentsCreate: 'erp_shift_assignments:create',
  shiftAssignmentsUpdate: 'erp_shift_assignments:update',
  shiftAssignmentsDelete: 'erp_shift_assignments:delete',
  shiftAssignmentsRestore: 'erp_shift_assignments:restore',
  shiftAssignmentsViewDeleted: 'erp_shift_assignments:view_deleted',

  // ----- leave ------------------------------------------------------------------
  // Leave types are configurable DATA, not an enum — which is why they carry
  // module codes of their own rather than riding on the request module.
  leaveTypesView: 'erp_leave_types:view',
  leaveTypesCreate: 'erp_leave_types:create',
  leaveTypesUpdate: 'erp_leave_types:update',
  leaveTypesDelete: 'erp_leave_types:delete',
  leaveTypesRestore: 'erp_leave_types:restore',
  leaveTypesViewDeleted: 'erp_leave_types:view_deleted',

  leaveBalancesView: 'erp_leave_balances:view',
  leaveBalancesCreate: 'erp_leave_balances:create',
  leaveBalancesUpdate: 'erp_leave_balances:update',
  leaveBalancesDelete: 'erp_leave_balances:delete',
  leaveBalancesRestore: 'erp_leave_balances:restore',
  leaveBalancesViewDeleted: 'erp_leave_balances:view_deleted',

  leaveRequestsView: 'erp_leave_requests:view',
  leaveRequestsCreate: 'erp_leave_requests:create',
  leaveRequestsUpdate: 'erp_leave_requests:update',
  leaveRequestsDelete: 'erp_leave_requests:delete',
  leaveRequestsRestore: 'erp_leave_requests:restore',
  leaveRequestsViewDeleted: 'erp_leave_requests:view_deleted',
  /*
   * DECIDING HAS ITS OWN CODE. The clerk who fixes a typo in a request is
   * routinely not the manager who may grant it, and one code could not express
   * that. Cancelling stays on `update` — withdrawing is not a decision about
   * whether the leave is owed.
   */
  leaveRequestsApprove: 'erp_leave_requests:approve',

  // ----- overtime -----------------------------------------------------------------
  // Overtime is calculable from attendance but never automatically approved:
  // attendance knows how long somebody stayed, not whether the factory meant to
  // pay for it. Deciding therefore carries its own code, as leave does.
  overtimeView: 'erp_overtime_requests:view',
  overtimeCreate: 'erp_overtime_requests:create',
  overtimeUpdate: 'erp_overtime_requests:update',
  overtimeDelete: 'erp_overtime_requests:delete',
  overtimeRestore: 'erp_overtime_requests:restore',
  overtimeViewDeleted: 'erp_overtime_requests:view_deleted',
  overtimeApprove: 'erp_overtime_requests:approve',

  // ----- payroll ------------------------------------------------------------------
  payrollInputsView: 'erp_payroll_inputs:view',
  payrollInputsCreate: 'erp_payroll_inputs:create',
  payrollInputsUpdate: 'erp_payroll_inputs:update',
  payrollInputsDelete: 'erp_payroll_inputs:delete',
  payrollInputsRestore: 'erp_payroll_inputs:restore',
  payrollInputsViewDeleted: 'erp_payroll_inputs:view_deleted',

  /*
   * FOUR SEPARATE VERBS on the period, because a payroll run is four separate
   * acts of authority: computing it, signing it off and releasing the money are
   * rarely the same person's job. Granting one must not grant the next.
   */
  payrollPeriodsView: 'erp_payroll_periods:view',
  payrollPeriodsCreate: 'erp_payroll_periods:create',
  payrollPeriodsUpdate: 'erp_payroll_periods:update',
  payrollPeriodsDelete: 'erp_payroll_periods:delete',
  payrollPeriodsRestore: 'erp_payroll_periods:restore',
  payrollPeriodsViewDeleted: 'erp_payroll_periods:view_deleted',
  payrollPeriodsProcess: 'erp_payroll_periods:process',
  payrollPeriodsApprove: 'erp_payroll_periods:approve',
  payrollPeriodsPay: 'erp_payroll_periods:pay',

  /** Read-only everywhere: payslips are produced by the run, never typed. */
  employeePayrollsView: 'erp_employee_payrolls:view',

  advancesView: 'erp_salary_advances:view',
  advancesCreate: 'erp_salary_advances:create',
  advancesUpdate: 'erp_salary_advances:update',
  advancesDelete: 'erp_salary_advances:delete',
  advancesRestore: 'erp_salary_advances:restore',
  advancesViewDeleted: 'erp_salary_advances:view_deleted',

  deductionsView: 'erp_deductions:view',
  deductionsCreate: 'erp_deductions:create',
  deductionsUpdate: 'erp_deductions:update',
  deductionsDelete: 'erp_deductions:delete',
  deductionsRestore: 'erp_deductions:restore',
  deductionsViewDeleted: 'erp_deductions:view_deleted',

  // ----- capture devices ----------------------------------------------------------
  // The terminals that push punches. Separate from `erp_attendance`: whoever
  // registers a fingerprint reader and hands out its key is not the clerk who
  // corrects a day on the sheet.
  attendanceDevicesView: 'erp_attendance_devices:view',
  attendanceDevicesCreate: 'erp_attendance_devices:create',
  attendanceDevicesUpdate: 'erp_attendance_devices:update',
  attendanceDevicesDelete: 'erp_attendance_devices:delete',
  attendanceDevicesRestore: 'erp_attendance_devices:restore',
  attendanceDevicesViewDeleted: 'erp_attendance_devices:view_deleted',

  // ----- documents ----------------------------------------------------------------
  employeeDocumentsView: 'erp_employee_documents:view',
  employeeDocumentsCreate: 'erp_employee_documents:create',
  employeeDocumentsUpdate: 'erp_employee_documents:update',
  employeeDocumentsDelete: 'erp_employee_documents:delete',
  employeeDocumentsRestore: 'erp_employee_documents:restore',
  employeeDocumentsViewDeleted: 'erp_employee_documents:view_deleted',

  /*
   * HR reports carry NO code of their own. Each report is guarded on the `view`
   * code of the module whose data it reads — a separate report permission would
   * be a way to see salary totals without holding `erp_employee_payrolls:view`,
   * precisely the hole a permission catalogue exists to close.
   */

  // ----- the working day --------------------------------------------------------
  // The module payroll reads. There is no separate code for the summary: it
  // reports exactly the rows `view` already returns.
  attendanceView: 'erp_attendance:view',
  attendanceCreate: 'erp_attendance:create',
  attendanceUpdate: 'erp_attendance:update',
  attendanceDelete: 'erp_attendance:delete',
  attendanceRestore: 'erp_attendance:restore',
  attendanceViewDeleted: 'erp_attendance:view_deleted',

  // ----- people ---------------------------------------------------------------
  employeesView: 'erp_employees:view',
  employeesCreate: 'erp_employees:create',
  employeesUpdate: 'erp_employees:update',
  employeesDelete: 'erp_employees:delete',
  employeesRestore: 'erp_employees:restore',
  employeesViewDeleted: 'erp_employees:view_deleted',


  // ===== accounting ===========================================================
  // Two verbs here exist nowhere else in the app, and both are separate from
  // `update` on purpose: writing a voucher and committing it to the books are
  // different acts of authority, and so are renaming a fiscal year and
  // declaring a month final.

  // ----- purchase invoices ----------------------------------------------------
  // POST is the one that matters: it is what finally DEBITS goods-received-
  // not-invoiced, the account that until this module existed only ever grew.
  purchaseInvoicesView: 'erp_purchase_invoices:view',
  purchaseInvoicesCreate: 'erp_purchase_invoices:create',
  purchaseInvoicesUpdate: 'erp_purchase_invoices:update',
  purchaseInvoicesDelete: 'erp_purchase_invoices:delete',
  purchaseInvoicesRestore: 'erp_purchase_invoices:restore',
  purchaseInvoicesViewDeleted: 'erp_purchase_invoices:view_deleted',
  purchaseInvoicesPost: 'erp_purchase_invoices:post',

  // ----- sales invoices -------------------------------------------------------
  // The first document in this ERP that ever books REVENUE.
  salesInvoicesView: 'erp_sales_invoices:view',
  salesInvoicesCreate: 'erp_sales_invoices:create',
  salesInvoicesUpdate: 'erp_sales_invoices:update',
  salesInvoicesDelete: 'erp_sales_invoices:delete',
  salesInvoicesRestore: 'erp_sales_invoices:restore',
  salesInvoicesViewDeleted: 'erp_sales_invoices:view_deleted',
  salesInvoicesPost: 'erp_sales_invoices:post',

  // ----- payments and receipts ------------------------------------------------
  // POST moves money in the books: whoever records that a cheque was written is
  // routinely not whoever may say it cleared.
  paymentsView: 'erp_payments:view',
  paymentsCreate: 'erp_payments:create',
  paymentsUpdate: 'erp_payments:update',
  paymentsDelete: 'erp_payments:delete',
  paymentsRestore: 'erp_payments:restore',
  paymentsViewDeleted: 'erp_payments:view_deleted',
  paymentsPost: 'erp_payments:post',

  /*
   * The rate catalogue is its OWN grant, and narrow for the reason the expense
   * catalogue is: whoever raises an invoice PICKS a code and needs nothing
   * here, while deciding that the standard rate is now 15% is a decision with a
   * legal instrument behind it. One person may bill; fewer may change what
   * billing means.
   *
   * No `post` — a code is not a document and never reaches the books on its
   * own. It gets there only as a figure an invoice snapshotted.
   */
  /*
   * ONE code, and no `view`.
   *
   * Reading the profile is ungated on the server, deliberately: the letterhead
   * appears on every document anybody prints, and a `view` code would mean a
   * salesperson without it printed invoices carrying no seller name and no tax
   * number — a blank letterhead nobody would think to report.
   *
   * This gates the SCREEN and the three writes behind it.
   */
  companyProfileUpdate: 'erp_company_profile:update',

  taxCodesView: 'erp_tax_codes:view',
  taxCodesCreate: 'erp_tax_codes:create',
  taxCodesUpdate: 'erp_tax_codes:update',
  taxCodesDelete: 'erp_tax_codes:delete',
  taxCodesRestore: 'erp_tax_codes:restore',
  taxCodesViewDeleted: 'erp_tax_codes:view_deleted',

  // ----- operating expenses ---------------------------------------------------
  /*
   * The catalogue is its OWN grant, and a narrow one: whoever records the
   * electricity bill needs `expensesCreate` and nothing here, while deciding
   * that electricity is account 5210 is an accountant's job. Folding the two
   * together would hand the chart of accounts to everybody who opens the post.
   */
  expenseCategoriesView: 'erp_expense_categories:view',
  expenseCategoriesCreate: 'erp_expense_categories:create',
  expenseCategoriesUpdate: 'erp_expense_categories:update',
  expenseCategoriesDelete: 'erp_expense_categories:delete',
  expenseCategoriesRestore: 'erp_expense_categories:restore',
  expenseCategoriesViewDeleted: 'erp_expense_categories:view_deleted',

  // POST commits the voucher, and on a PAID one that is the moment money leaves
  // the till — so it is separate from CREATE, like everywhere else here.
  expensesView: 'erp_expenses:view',
  expensesCreate: 'erp_expenses:create',
  expensesUpdate: 'erp_expenses:update',
  expensesDelete: 'erp_expenses:delete',
  expensesRestore: 'erp_expenses:restore',
  expensesViewDeleted: 'erp_expenses:view_deleted',
  expensesPost: 'erp_expenses:post',

  // ----- treasury: the tills and banks the money actually sits in -------------
  /*
   * The catalogue is its OWN grant, and a narrow one — the same split the
   * expense categories make. Mapping a till to a ledger account is an
   * accountant's job; walking cash to the bank is not, and folding the two
   * together would hand the chart of accounts to whoever carries the money.
   *
   * There is no `post` here because an account does not move anything, and no
   * balance permission because nothing stores a balance.
   */
  treasuryAccountsView: 'erp_treasury_accounts:view',
  treasuryAccountsCreate: 'erp_treasury_accounts:create',
  treasuryAccountsUpdate: 'erp_treasury_accounts:update',
  treasuryAccountsDelete: 'erp_treasury_accounts:delete',
  treasuryAccountsRestore: 'erp_treasury_accounts:restore',
  treasuryAccountsViewDeleted: 'erp_treasury_accounts:view_deleted',

  /*
   * POST is the one that matters. UPDATE and DELETE reach DRAFTS only, so
   * whoever keys the transfer can hold everything except the authority to
   * release the money — the ordinary division in a treasury office, and the
   * whole reason the draft state exists.
   *
   * Reversing is guarded on POST as well: undoing a commitment is the same
   * authority as making one.
   */
  treasuryTransfersView: 'erp_treasury_transfers:view',
  treasuryTransfersCreate: 'erp_treasury_transfers:create',
  treasuryTransfersUpdate: 'erp_treasury_transfers:update',
  treasuryTransfersDelete: 'erp_treasury_transfers:delete',
  treasuryTransfersRestore: 'erp_treasury_transfers:restore',
  treasuryTransfersViewDeleted: 'erp_treasury_transfers:view_deleted',
  treasuryTransfersPost: 'erp_treasury_transfers:post',

  // ----- currencies -----------------------------------------------------------
  currenciesView: 'erp_currencies:view',
  currenciesCreate: 'erp_currencies:create',
  currenciesUpdate: 'erp_currencies:update',
  currenciesDelete: 'erp_currencies:delete',
  currenciesRestore: 'erp_currencies:restore',
  currenciesViewDeleted: 'erp_currencies:view_deleted',

  // ----- exchange rates -------------------------------------------------------
  // `sync` is the one that matters: it is the only permission in the ERP that
  // makes the server call an outside service, so whoever may type a rate is not
  // automatically whoever may point the installation at a public API.
  exchangeRatesView: 'erp_exchange_rates:view',
  exchangeRatesCreate: 'erp_exchange_rates:create',
  exchangeRatesUpdate: 'erp_exchange_rates:update',
  exchangeRatesDelete: 'erp_exchange_rates:delete',
  exchangeRatesRestore: 'erp_exchange_rates:restore',
  exchangeRatesViewDeleted: 'erp_exchange_rates:view_deleted',
  exchangeRatesSync: 'erp_exchange_rates:sync',

  // ----- chart of accounts ----------------------------------------------------
  accountsView: 'erp_accounts:view',
  accountsCreate: 'erp_accounts:create',
  accountsUpdate: 'erp_accounts:update',
  accountsDelete: 'erp_accounts:delete',
  accountsRestore: 'erp_accounts:restore',
  accountsViewDeleted: 'erp_accounts:view_deleted',

  // ----- fiscal years ---------------------------------------------------------
  fiscalYearsView: 'erp_fiscal_years:view',
  fiscalYearsCreate: 'erp_fiscal_years:create',
  fiscalYearsUpdate: 'erp_fiscal_years:update',
  fiscalYearsDelete: 'erp_fiscal_years:delete',
  fiscalYearsRestore: 'erp_fiscal_years:restore',
  fiscalYearsViewDeleted: 'erp_fiscal_years:view_deleted',
  /** Locking or reopening a month, and closing a year. */
  fiscalYearsClose: 'erp_fiscal_years:close',

  // ----- journal entries ------------------------------------------------------
  journalEntriesView: 'erp_journal_entries:view',
  journalEntriesCreate: 'erp_journal_entries:create',
  journalEntriesUpdate: 'erp_journal_entries:update',
  journalEntriesDelete: 'erp_journal_entries:delete',
  journalEntriesRestore: 'erp_journal_entries:restore',
  journalEntriesViewDeleted: 'erp_journal_entries:view_deleted',
  /** Committing an entry to the books, and reversing one. */
  journalEntriesPost: 'erp_journal_entries:post',

  // ----- accounting settings --------------------------------------------------
  /*
   * Two codes, because a singleton is read and edited — never created or
   * deleted. `update` decides which account every automatic entry lands on,
   * which is a wider grant than it looks and the reason this is its own module
   * rather than part of the chart.
   */
  accountingSettingsView: 'erp_accounting_settings:view',
  accountingSettingsUpdate: 'erp_accounting_settings:update',

  /*
   * The four reports are guarded on `erp_journal_entries:view` — what they read
   * IS the journal. A `reports:*` code of its own would be a way to see the
   * factory's figures without holding the one that governs them, which is the
   * same rule the HR reports follow.
   */
  // ----- the audit trail ----------------------------------------------------------
  /*
   * NOT `erp_`-prefixed, unlike every other code here — the collection is
   * `audit_logs`, shared with the other APIs, and the code follows it.
   *
   * DELIBERATELY NOT BUNDLED with any module. The trail is what an investigator
   * reads, and it must not become grantable by accident alongside an ordinary
   * module: whoever can see employees should not thereby see who changed whose
   * salary and when.
   */
  auditLogsView: 'audit_logs:view',
} as const;

export type PermKey = (typeof PERM)[keyof typeof PERM];
