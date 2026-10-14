/**
 * Where a record lives, so the trail can open it.
 *
 * ## Only the modules with a page of their own
 *
 * An audit row names a record; most of those records are rows in a list and a
 * modal, with no address to link to. Rather than sending somebody to a list and
 * letting them hunt, a module with no details page gets **no link at all** — a
 * link that lands on the wrong screen is worse than a name that is only a name.
 *
 * The map is written out by hand rather than derived from the routes, because
 * the two do not correspond: `erp_employee_payrolls` opens under `hr/payroll`,
 * and several modules share one page. A generated guess would be wrong exactly
 * where it matters.
 */
const RECORD_PAGES: Record<string, string> = {
  erp_employees: '/hr/employees',
  erp_employee_payrolls: '/hr/payroll',
  erp_items: '/inventory/items',
  erp_stock_lots: '/inventory/stock-lots',
  erp_stock_movements: '/inventory/stock-movements',
  erp_purchase_orders: '/purchasing/purchase-orders',
  erp_goods_receipts: '/purchasing/goods-receipts',
  erp_purchase_invoices: '/receivables/purchase-invoices',
  erp_production_orders: '/production/production-orders',
  erp_production_runs: '/production/production-runs',
  erp_cutting_orders: '/slitting/cutting-orders',
  erp_quality_inspections: '/quality/inspections',
  erp_product_specs: '/sales/product-specs',
  erp_sales_orders: '/sales/sales-orders',
  erp_delivery_notes: '/sales/delivery-notes',
  erp_sales_returns: '/sales/sales-returns',
  erp_maintenance_orders: '/maintenance/maintenance-orders',
  erp_treasury_transfers: '/treasury/transfers',
  erp_fiscal_years: '/accounting/fiscal-years',
  erp_devices: '/devices',
};

/**
 * The link to the record an entry is about, or `null` where there is none.
 *
 * `null` also for a record that no longer exists: the server says so with
 * `entityExists`, and a link to a hard-deleted document is a 404 dressed as an
 * answer.
 */
export function auditRecordLink(
  module: string | undefined,
  entityId: unknown,
  entityExists?: boolean,
): string[] | null {
  if (!module || !entityId || entityExists === false) return null;
  const page = RECORD_PAGES[module];
  return page ? [page, String(entityId)] : null;
}
