import { Routes } from '@angular/router';
import { permissionGuard } from '@space/core-permissions';
import { pageHead } from '@space/ui';

import { authGuard, guestGuard } from './core/auth/auth.guard';
import { Blank } from './core/layout/blank/blank';
import { Shell } from './core/layout/shell/shell';
import { DeletedRecordsConfig } from './shared/deleted-records/deleted-records-page';
import {
  ItemCategoriesApi,
  ItemsApi,
  UnitsApi,
  WarehousesApi,
} from './modules/inventory/data-access/inventory.api';
import {
  StockLotsApi,
  StockMovementsApi,
} from './modules/inventory/data-access/stock.api';
import {
  GoodsReceiptsApi,
  PartnersApi,
  PurchaseOrdersApi,
} from './modules/purchasing/data-access/purchasing.api';
import {
  CostComponentsApi,
  MachinesApi,
  ProductionLinesApi,
  ProductionStagesApi,
  QualityParametersApi,
  RecipesApi,
  WasteTypesApi,
} from './modules/manufacturing/data-access/manufacturing.api';
import {
  ProductionOrdersDeletedApi,
  ProductionRunsDeletedApi,
} from './modules/production/data-access/production.api';
import { QualityInspectionsDeletedApi } from './modules/quality/data-access/quality.api';
import {
  CuttingOrdersDeletedApi,
  CuttingPatternsApi,
} from './modules/slitting/data-access/slitting.api';
import {
  DeliveryNotesDeletedApi,
  ProductSpecsDeletedApi,
  SalesOrdersDeletedApi,
  SalesReturnsDeletedApi,
} from './modules/sales/data-access/sales.api';
import { CostSheetsDeletedApi } from './modules/costing/data-access/costing.api';
import {
  DowntimeEventsDeletedApi,
  DowntimeReasonsDeletedApi,
  MaintenanceOrdersDeletedApi,
} from './modules/maintenance/data-access/maintenance.api';
import {
  DeviceProfilesDeletedApi,
  DevicesDeletedApi,
  WeighingTicketsDeletedApi,
} from './modules/devices/data-access/devices.api';
import {
  CurrenciesDeletedApi,
  ExchangeRatesDeletedApi,
} from './modules/accounting/data-access/currency.api';
import { TaxCodesApi } from './modules/accounting/data-access/tax-code.api';
import {
  PaymentsDeletedApi,
  PurchaseInvoicesDeletedApi,
  SalesInvoicesDeletedApi,
} from './modules/receivables/data-access/receivables.api';
import {
  ExpenseCategoriesApi,
  ExpensesDeletedApi,
} from './modules/expenses/data-access/expenses.api';
import {
  TransfersDeletedApi,
  TreasuryAccountsApi,
} from './modules/treasury/data-access/treasury.api';
import {
  DepartmentsApi,
  EmployeesApi,
  PositionsApi,
  LeaveTypesApi,
  PayrollPeriodsApi,
  SectionsApi,
  ShiftsApi,
} from './modules/hr/data-access/hr.api';
import {
  AccountsApi,
  FiscalYearsApi,
  JournalEntriesDeletedApi,
} from './modules/accounting/data-access/accounting.api';
import { PERM } from './core/permissions/perm-keys';

/**
 * Factory ERP routes.
 *
 * Every screen is lazy-loaded, gated by the permission its endpoints require,
 * and names itself through `pageHead({ … })`. The guards only hide routes — the
 * server re-checks every call, so a hand-typed URL gets a 403 rather than data.
 *
 * The head lives in route `data` rather than in each page's providers because
 * `<app-page-head>` is rendered once by the SHELL, which sits above a route's
 * injector and could not read a route-level provider. It also means a new
 * screen needs no head markup at all.
 *
 * A `/deleted` list is gated on `view_deleted`, never on `view`: those
 * endpoints return 403 without it rather than an empty list, so a route the
 * user could reach would only ever lead to an error.
 */

const INVENTORY_CRUMB = { labelKey: 'factory.inventory.title', link: ['/inventory/items'] };
const PURCHASING_CRUMB = {
  labelKey: 'factory.purchasing.title',
  link: ['/purchasing/goods-receipts'],
};
const MANUFACTURING_CRUMB = {
  labelKey: 'factory.manufacturing.title',
  link: ['/manufacturing/production-lines'],
};
const PRODUCTION_CRUMB = {
  labelKey: 'factory.production.title',
  link: ['/production/production-orders'],
};
const QUALITY_CRUMB = {
  labelKey: 'factory.quality.title',
  link: ['/quality/inspections'],
};
const SLITTING_CRUMB = {
  labelKey: 'factory.slitting.title',
  link: ['/slitting/cutting-orders'],
};
const SALES_CRUMB = {
  labelKey: 'factory.sales.title',
  link: ['/sales/orders'],
};
const COSTING_CRUMB = {
  labelKey: 'factory.costing.title',
  link: ['/costing/cost-sheets'],
};
const MAINTENANCE_CRUMB = {
  labelKey: 'factory.maintenance.title',
  link: ['/maintenance/downtime-events'],
};
const DEVICES_CRUMB = { labelKey: 'factory.devices.title', link: ['/devices'] };
const WEIGHBRIDGE_CRUMB = {
  labelKey: 'factory.weighbridge.title',
  link: ['/weighbridge'],
};
const RECEIVABLES_CRUMB = {
  labelKey: 'factory.receivables.title',
  link: ['/receivables/sales-invoices'],
};
const EXPENSES_CRUMB = {
  labelKey: 'factory.expensesArea.title',
  link: ['/expenses/vouchers'],
};
const TREASURY_CRUMB = {
  labelKey: 'factory.treasury.title',
  link: ['/treasury/transfers'],
};
const SETTINGS_CRUMB = { labelKey: 'sidebar.sections.settings' };
const HR_CRUMB = { labelKey: 'factory.hr.title', link: ['/hr/employees'] };
const ACCOUNTING_CRUMB = { labelKey: 'factory.accounting.title', link: ['/accounting'] };

/**
 * Route data for a restore queue: what the shared screen needs, plus the head.
 *
 * `areaCrumb` keeps the trail honest across areas — an inventory queue sits
 * under Inventory, an HR one under Human Resources.
 */
function deletedRecords(
  config: DeletedRecordsConfig,
  areaCrumb: { labelKey: string; link?: string[] },
  moduleCrumb: { labelKey: string; link: string[] },
) {
  return {
    deleted: config,
    ...pageHead({
      crumbs: [areaCrumb, moduleCrumb, { labelKey: 'factory.deleted.title' }],
      descriptionKey: 'factory.deleted.emptyHint',
    }),
  };
}

const deletedRecordsPage = () =>
  import('./shared/deleted-records/deleted-records-page').then((m) => m.DeletedRecordsPage);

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

      // ----- inventory: units of measure ------------------------------------
      // Units come first in dependency order: an item cannot be created before
      // the unit anchoring its quantities exists.
      {
        path: 'inventory/units',
        canMatch: [permissionGuard(PERM.unitsView)],
        data: pageHead({
          crumbs: [INVENTORY_CRUMB, { labelKey: 'factory.units.title', link: ['/inventory/units'] }],
          descriptionKey: 'factory.units.description',
          deleted: {
            link: '/inventory/units/deleted',
            perm: PERM.unitsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/inventory/units/units-page').then((m) => m.UnitsPage),
      },
      {
        path: 'inventory/units/deleted',
        canMatch: [permissionGuard(PERM.unitsViewDeleted)],
        data: deletedRecords(
          {
            api: UnitsApi,
            restorePerm: PERM.unitsRestore,
            restoredToastKey: 'factory.units.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.units.title', link: ['/inventory/units'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- inventory: item categories --------------------------------------
      {
        path: 'inventory/categories',
        canMatch: [permissionGuard(PERM.itemCategoriesView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.itemCategories.title', link: ['/inventory/categories'] },
          ],
          descriptionKey: 'factory.itemCategories.description',
          deleted: {
            link: '/inventory/categories/deleted',
            perm: PERM.itemCategoriesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/inventory/item-categories/item-categories-page').then(
            (m) => m.ItemCategoriesPage,
          ),
      },
      {
        path: 'inventory/categories/deleted',
        canMatch: [permissionGuard(PERM.itemCategoriesViewDeleted)],
        data: deletedRecords(
          {
            api: ItemCategoriesApi,
            restorePerm: PERM.itemCategoriesRestore,
            restoredToastKey: 'factory.itemCategories.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.itemCategories.title', link: ['/inventory/categories'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- inventory: items -------------------------------------------------
      {
        path: 'inventory/items',
        canMatch: [permissionGuard(PERM.itemsView)],
        data: pageHead({
          crumbs: [INVENTORY_CRUMB, { labelKey: 'factory.items.title', link: ['/inventory/items'] }],
          descriptionKey: 'factory.items.description',
          deleted: {
            link: '/inventory/items/deleted',
            perm: PERM.itemsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/inventory/items/items-page').then((m) => m.ItemsPage),
      },
      {
        path: 'inventory/items/deleted',
        canMatch: [permissionGuard(PERM.itemsViewDeleted)],
        data: deletedRecords(
          {
            api: ItemsApi,
            restorePerm: PERM.itemsRestore,
            restoredToastKey: 'factory.items.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.items.title', link: ['/inventory/items'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `items/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable — the same trap the lot and movement routes carry a note
         * about.
         */
        path: 'inventory/items/:id',
        canMatch: [permissionGuard(PERM.itemsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.items.title', link: ['/inventory/items'] },
          ],
          descriptionKey: 'factory.items.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/inventory/items/item-details-page').then(
            (m) => m.ItemDetailsPage,
          ),
      },

      // ----- inventory: warehouses --------------------------------------------
      {
        path: 'inventory/warehouses',
        canMatch: [permissionGuard(PERM.warehousesView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.warehouses.title', link: ['/inventory/warehouses'] },
          ],
          descriptionKey: 'factory.warehouses.description',
          deleted: {
            link: '/inventory/warehouses/deleted',
            perm: PERM.warehousesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/inventory/warehouses/warehouses-page').then((m) => m.WarehousesPage),
      },
      {
        path: 'inventory/warehouses/deleted',
        canMatch: [permissionGuard(PERM.warehousesViewDeleted)],
        data: deletedRecords(
          {
            api: WarehousesApi,
            restorePerm: PERM.warehousesRestore,
            restoredToastKey: 'factory.warehouses.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.warehouses.title', link: ['/inventory/warehouses'] },
        ),
        loadComponent: deletedRecordsPage,
      },


      // ----- inventory: the stock ledger ---------------------------------------
      {
        path: 'inventory/stock-movements',
        canMatch: [permissionGuard(PERM.stockMovementsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            {
              labelKey: 'factory.stockMovements.title',
              link: ['/inventory/stock-movements'],
            },
          ],
          descriptionKey: 'factory.stockMovements.description',
          deleted: {
            link: '/inventory/stock-movements/deleted',
            perm: PERM.stockMovementsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-movements/stock-movements-page').then(
            (m) => m.StockMovementsPage,
          ),
      },
      {
        path: 'inventory/stock-movements/deleted',
        canMatch: [permissionGuard(PERM.stockMovementsViewDeleted)],
        data: deletedRecords(
          {
            api: StockMovementsApi,
            restorePerm: PERM.stockMovementsRestore,
            restoredToastKey: 'factory.stockMovements.restored',
          },
          INVENTORY_CRUMB,
          {
            labelKey: 'factory.stockMovements.title',
            link: ['/inventory/stock-movements'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `stock-movements/deleted` is declared ABOVE this, or
         * the literal segment is parsed as an id and the deleted-records screen
         * becomes unreachable — the same trap the devices and production-order
         * routes carry a note about.
         */
        path: 'inventory/stock-movements/:id',
        canMatch: [permissionGuard(PERM.stockMovementsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            {
              labelKey: 'factory.stockMovements.title',
              link: ['/inventory/stock-movements'],
            },
          ],
          descriptionKey: 'factory.stockMovements.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-movements/movement-details-page').then(
            (m) => m.MovementDetailsPage,
          ),
      },

      // ----- inventory: lots and reels -----------------------------------------
      {
        path: 'inventory/stock-lots',
        canMatch: [permissionGuard(PERM.stockLotsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.stockLots.title', link: ['/inventory/stock-lots'] },
          ],
          descriptionKey: 'factory.stockLots.description',
          deleted: {
            link: '/inventory/stock-lots/deleted',
            perm: PERM.stockLotsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-lots/stock-lots-page').then(
            (m) => m.StockLotsPage,
          ),
      },
      {
        path: 'inventory/stock-lots/deleted',
        canMatch: [permissionGuard(PERM.stockLotsViewDeleted)],
        data: deletedRecords(
          {
            api: StockLotsApi,
            restorePerm: PERM.stockLotsRestore,
            restoredToastKey: 'factory.stockLots.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.stockLots.title', link: ['/inventory/stock-lots'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        // Declared BELOW `deleted` — Nest is not the only router that matches in
        // order, and `:id` above it would swallow the literal segment.
        path: 'inventory/stock-lots/:id/trace',
        canMatch: [permissionGuard(PERM.stockLotsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.stockLots.title', link: ['/inventory/stock-lots'] },
            { labelKey: 'factory.lotTrace.title' },
          ],
          descriptionKey: 'factory.lotTrace.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-lots/lot-trace-page').then(
            (m) => m.LotTracePage,
          ),
      },
      {
        /*
         * Declared BELOW both `deleted` and `:id/trace`. The trace route is
         * four segments and this is three, so the router would not confuse the
         * two — but `deleted` is three as well, and an id pattern above it
         * swallows the literal.
         */
        path: 'inventory/stock-lots/:id',
        canMatch: [permissionGuard(PERM.stockLotsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.stockLots.title', link: ['/inventory/stock-lots'] },
          ],
          descriptionKey: 'factory.stockLots.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-lots/lot-details-page').then(
            (m) => m.LotDetailsPage,
          ),
      },

      // ----- inventory: what the ledger reports --------------------------------
      {
        path: 'inventory/stock/on-hand',
        canMatch: [permissionGuard(PERM.stockMovementsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.stockOnHand.title', link: ['/inventory/stock/on-hand'] },
          ],
          descriptionKey: 'factory.stockOnHand.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-reports/stock-on-hand-page').then(
            (m) => m.StockOnHandPage,
          ),
      },
      {
        path: 'inventory/stock/ledger/:itemId',
        canMatch: [permissionGuard(PERM.stockMovementsView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.stockOnHand.title', link: ['/inventory/stock/on-hand'] },
            { labelKey: 'factory.itemLedger.title' },
          ],
          descriptionKey: 'factory.itemLedger.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/stock-reports/item-ledger-page').then(
            (m) => m.ItemLedgerPage,
          ),
      },

      // ===== purchasing =======================================================
      // Partners first: an order and a receipt both name one, and neither can be
      // keyed until the supplier exists.
      {
        path: 'purchasing/partners',
        canMatch: [permissionGuard(PERM.partnersView)],
        data: pageHead({
          crumbs: [
            PURCHASING_CRUMB,
            { labelKey: 'factory.partners.title', link: ['/purchasing/partners'] },
          ],
          descriptionKey: 'factory.partners.description',
          deleted: {
            link: '/purchasing/partners/deleted',
            perm: PERM.partnersViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/purchasing/partners/partners-page').then(
            (m) => m.PartnersPage,
          ),
      },
      {
        path: 'purchasing/partners/deleted',
        canMatch: [permissionGuard(PERM.partnersViewDeleted)],
        data: deletedRecords(
          {
            api: PartnersApi,
            restorePerm: PERM.partnersRestore,
            restoredToastKey: 'factory.partners.restored',
          },
          PURCHASING_CRUMB,
          { labelKey: 'factory.partners.title', link: ['/purchasing/partners'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'purchasing/purchase-orders',
        canMatch: [permissionGuard(PERM.purchaseOrdersView)],
        data: pageHead({
          crumbs: [
            PURCHASING_CRUMB,
            {
              labelKey: 'factory.purchaseOrders.title',
              link: ['/purchasing/purchase-orders'],
            },
          ],
          descriptionKey: 'factory.purchaseOrders.description',
          deleted: {
            link: '/purchasing/purchase-orders/deleted',
            perm: PERM.purchaseOrdersViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/purchasing/purchase-orders/purchase-orders-page').then(
            (m) => m.PurchaseOrdersPage,
          ),
      },
      {
        path: 'purchasing/purchase-orders/deleted',
        canMatch: [permissionGuard(PERM.purchaseOrdersViewDeleted)],
        data: deletedRecords(
          {
            api: PurchaseOrdersApi,
            restorePerm: PERM.purchaseOrdersRestore,
            restoredToastKey: 'factory.purchaseOrders.restored',
          },
          PURCHASING_CRUMB,
          {
            labelKey: 'factory.purchaseOrders.title',
            link: ['/purchasing/purchase-orders'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `purchase-orders/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'purchasing/purchase-orders/:id',
        canMatch: [permissionGuard(PERM.purchaseOrdersView)],
        data: pageHead({
          crumbs: [
            PURCHASING_CRUMB,
            {
              labelKey: 'factory.purchaseOrders.title',
              link: ['/purchasing/purchase-orders'],
            },
          ],
          descriptionKey: 'factory.purchaseOrders.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/purchasing/purchase-orders/purchase-order-details-page').then(
            (m) => m.PurchaseOrderDetailsPage,
          ),
      },

      {
        path: 'purchasing/goods-receipts',
        canMatch: [permissionGuard(PERM.goodsReceiptsView)],
        data: pageHead({
          crumbs: [
            PURCHASING_CRUMB,
            {
              labelKey: 'factory.goodsReceipts.title',
              link: ['/purchasing/goods-receipts'],
            },
          ],
          descriptionKey: 'factory.goodsReceipts.description',
          deleted: {
            link: '/purchasing/goods-receipts/deleted',
            perm: PERM.goodsReceiptsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/purchasing/goods-receipts/goods-receipts-page').then(
            (m) => m.GoodsReceiptsPage,
          ),
      },
      {
        path: 'purchasing/goods-receipts/deleted',
        canMatch: [permissionGuard(PERM.goodsReceiptsViewDeleted)],
        data: deletedRecords(
          {
            api: GoodsReceiptsApi,
            restorePerm: PERM.goodsReceiptsRestore,
            restoredToastKey: 'factory.goodsReceipts.restored',
          },
          PURCHASING_CRUMB,
          {
            labelKey: 'factory.goodsReceipts.title',
            link: ['/purchasing/goods-receipts'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `goods-receipts/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'purchasing/goods-receipts/:id',
        canMatch: [permissionGuard(PERM.goodsReceiptsView)],
        data: pageHead({
          crumbs: [
            PURCHASING_CRUMB,
            {
              labelKey: 'factory.goodsReceipts.title',
              link: ['/purchasing/goods-receipts'],
            },
          ],
          descriptionKey: 'factory.goodsReceipts.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/purchasing/goods-receipts/goods-receipt-details-page').then(
            (m) => m.GoodsReceiptDetailsPage,
          ),
      },
      {
        // Guarded by the receipts' own view code — the report is a reading of
        // them, and a code of its own would grant nothing new.
        path: 'purchasing/supplier-quality',
        canMatch: [permissionGuard(PERM.goodsReceiptsView)],
        data: pageHead({
          crumbs: [
            PURCHASING_CRUMB,
            {
              labelKey: 'factory.supplierQuality.title',
              link: ['/purchasing/supplier-quality'],
            },
          ],
          descriptionKey: 'factory.supplierQuality.description',
        }),
        loadComponent: () =>
          import('./modules/purchasing/reports/supplier-quality-page').then(
            (m) => m.SupplierQualityPage,
          ),
      },

      // ===== manufacturing setup ==============================================
      // Ordered the way the factory is configured, not alphabetically: lines
      // exist before the machines and stages that belong to them, and a recipe
      // names a product and a line that must already be there.
      {
        path: 'manufacturing/production-lines',
        canMatch: [permissionGuard(PERM.productionLinesView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            {
              labelKey: 'factory.productionLines.title',
              link: ['/manufacturing/production-lines'],
            },
          ],
          descriptionKey: 'factory.productionLines.description',
          deleted: {
            link: '/manufacturing/production-lines/deleted',
            perm: PERM.productionLinesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/manufacturing/production-lines/production-lines-page').then(
            (m) => m.ProductionLinesPage,
          ),
      },
      {
        path: 'manufacturing/production-lines/deleted',
        canMatch: [permissionGuard(PERM.productionLinesViewDeleted)],
        data: deletedRecords(
          {
            api: ProductionLinesApi,
            restorePerm: PERM.productionLinesRestore,
            restoredToastKey: 'factory.productionLines.restored',
          },
          MANUFACTURING_CRUMB,
          {
            labelKey: 'factory.productionLines.title',
            link: ['/manufacturing/production-lines'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'manufacturing/machines',
        canMatch: [permissionGuard(PERM.machinesView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            { labelKey: 'factory.machines.title', link: ['/manufacturing/machines'] },
          ],
          descriptionKey: 'factory.machines.description',
          deleted: {
            link: '/manufacturing/machines/deleted',
            perm: PERM.machinesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/manufacturing/machines/machines-page').then(
            (m) => m.MachinesPage,
          ),
      },
      {
        path: 'manufacturing/machines/deleted',
        canMatch: [permissionGuard(PERM.machinesViewDeleted)],
        data: deletedRecords(
          {
            api: MachinesApi,
            restorePerm: PERM.machinesRestore,
            restoredToastKey: 'factory.machines.restored',
          },
          MANUFACTURING_CRUMB,
          { labelKey: 'factory.machines.title', link: ['/manufacturing/machines'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // The process itself — the screen that makes the factory configurable.
      {
        path: 'manufacturing/production-stages',
        canMatch: [permissionGuard(PERM.productionStagesView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            {
              labelKey: 'factory.productionStages.title',
              link: ['/manufacturing/production-stages'],
            },
          ],
          descriptionKey: 'factory.productionStages.description',
          deleted: {
            link: '/manufacturing/production-stages/deleted',
            perm: PERM.productionStagesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/manufacturing/production-stages/production-stages-page').then(
            (m) => m.ProductionStagesPage,
          ),
      },
      {
        path: 'manufacturing/production-stages/deleted',
        canMatch: [permissionGuard(PERM.productionStagesViewDeleted)],
        data: deletedRecords(
          {
            api: ProductionStagesApi,
            restorePerm: PERM.productionStagesRestore,
            restoredToastKey: 'factory.productionStages.restored',
          },
          MANUFACTURING_CRUMB,
          {
            labelKey: 'factory.productionStages.title',
            link: ['/manufacturing/production-stages'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'manufacturing/recipes',
        canMatch: [permissionGuard(PERM.recipesView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            { labelKey: 'factory.recipes.title', link: ['/manufacturing/recipes'] },
          ],
          descriptionKey: 'factory.recipes.description',
          deleted: {
            link: '/manufacturing/recipes/deleted',
            perm: PERM.recipesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/manufacturing/recipes/recipes-page').then((m) => m.RecipesPage),
      },
      {
        path: 'manufacturing/recipes/deleted',
        canMatch: [permissionGuard(PERM.recipesViewDeleted)],
        data: deletedRecords(
          {
            api: RecipesApi,
            restorePerm: PERM.recipesRestore,
            restoredToastKey: 'factory.recipes.restored',
          },
          MANUFACTURING_CRUMB,
          { labelKey: 'factory.recipes.title', link: ['/manufacturing/recipes'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'manufacturing/waste-types',
        canMatch: [permissionGuard(PERM.wasteTypesView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            { labelKey: 'factory.wasteTypes.title', link: ['/manufacturing/waste-types'] },
          ],
          descriptionKey: 'factory.wasteTypes.description',
          deleted: {
            link: '/manufacturing/waste-types/deleted',
            perm: PERM.wasteTypesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/manufacturing/waste-types/waste-types-page').then(
            (m) => m.WasteTypesPage,
          ),
      },
      {
        path: 'manufacturing/waste-types/deleted',
        canMatch: [permissionGuard(PERM.wasteTypesViewDeleted)],
        data: deletedRecords(
          {
            api: WasteTypesApi,
            restorePerm: PERM.wasteTypesRestore,
            restoredToastKey: 'factory.wasteTypes.restored',
          },
          MANUFACTURING_CRUMB,
          { labelKey: 'factory.wasteTypes.title', link: ['/manufacturing/waste-types'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'manufacturing/quality-parameters',
        canMatch: [permissionGuard(PERM.qualityParametersView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            {
              labelKey: 'factory.qualityParameters.title',
              link: ['/manufacturing/quality-parameters'],
            },
          ],
          descriptionKey: 'factory.qualityParameters.description',
          deleted: {
            link: '/manufacturing/quality-parameters/deleted',
            perm: PERM.qualityParametersViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/manufacturing/quality-parameters/quality-parameters-page'
          ).then((m) => m.QualityParametersPage),
      },
      {
        path: 'manufacturing/quality-parameters/deleted',
        canMatch: [permissionGuard(PERM.qualityParametersViewDeleted)],
        data: deletedRecords(
          {
            api: QualityParametersApi,
            restorePerm: PERM.qualityParametersRestore,
            restoredToastKey: 'factory.qualityParameters.restored',
          },
          MANUFACTURING_CRUMB,
          {
            labelKey: 'factory.qualityParameters.title',
            link: ['/manufacturing/quality-parameters'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'manufacturing/cost-components',
        canMatch: [permissionGuard(PERM.costComponentsView)],
        data: pageHead({
          crumbs: [
            MANUFACTURING_CRUMB,
            {
              labelKey: 'factory.costComponents.title',
              link: ['/manufacturing/cost-components'],
            },
          ],
          descriptionKey: 'factory.costComponents.description',
          deleted: {
            link: '/manufacturing/cost-components/deleted',
            perm: PERM.costComponentsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/manufacturing/cost-components/cost-components-page').then(
            (m) => m.CostComponentsPage,
          ),
      },
      {
        path: 'manufacturing/cost-components/deleted',
        canMatch: [permissionGuard(PERM.costComponentsViewDeleted)],
        data: deletedRecords(
          {
            api: CostComponentsApi,
            restorePerm: PERM.costComponentsRestore,
            restoredToastKey: 'factory.costComponents.restored',
          },
          MANUFACTURING_CRUMB,
          {
            labelKey: 'factory.costComponents.title',
            link: ['/manufacturing/cost-components'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ===== production execution =============================================
      // The order comes first: a run names one, and the server refuses a run
      // against an order that has not been released.
      {
        path: 'production/production-orders',
        canMatch: [permissionGuard(PERM.productionOrdersView)],
        data: pageHead({
          crumbs: [
            PRODUCTION_CRUMB,
            {
              labelKey: 'factory.productionOrders.title',
              link: ['/production/production-orders'],
            },
          ],
          descriptionKey: 'factory.productionOrders.description',
          // The bin, rendered by the page head. The route already knows both
          // the path and the key, so the page's toolbar no longer repeats them.
          deleted: {
            link: '/production/production-orders/deleted',
            perm: PERM.productionOrdersViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/production/production-orders/production-orders-page').then(
            (m) => m.ProductionOrdersPage,
          ),
      },
      {
        path: 'production/production-orders/deleted',
        canMatch: [permissionGuard(PERM.productionOrdersViewDeleted)],
        data: deletedRecords(
          {
            api: ProductionOrdersDeletedApi,
            restorePerm: PERM.productionOrdersRestore,
            restoredToastKey: 'factory.productionOrders.restored',
          },
          PRODUCTION_CRUMB,
          {
            labelKey: 'factory.productionOrders.title',
            link: ['/production/production-orders'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `production-orders/deleted` is declared ABOVE this, or
         * the literal segment is parsed as an id and the deleted-records screen
         * becomes unreachable — the same trap the `devices/*` routes carry a
         * note about.
         */
        path: 'production/production-orders/:id',
        canMatch: [permissionGuard(PERM.productionOrdersView)],
        data: pageHead({
          crumbs: [
            PRODUCTION_CRUMB,
            {
              labelKey: 'factory.productionOrders.title',
              link: ['/production/production-orders'],
            },
          ],
          descriptionKey: 'factory.productionOrders.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/production/production-orders/production-order-page').then(
            (m) => m.ProductionOrderPage,
          ),
      },

      {
        path: 'production/production-runs',
        canMatch: [permissionGuard(PERM.productionRunsView)],
        data: pageHead({
          crumbs: [
            PRODUCTION_CRUMB,
            {
              labelKey: 'factory.productionRuns.title',
              link: ['/production/production-runs'],
            },
          ],
          descriptionKey: 'factory.productionRuns.description',
          deleted: {
            link: '/production/production-runs/deleted',
            perm: PERM.productionRunsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/production/production-runs/production-runs-page').then(
            (m) => m.ProductionRunsPage,
          ),
      },
      {
        path: 'production/production-runs/deleted',
        canMatch: [permissionGuard(PERM.productionRunsViewDeleted)],
        data: deletedRecords(
          {
            api: ProductionRunsDeletedApi,
            restorePerm: PERM.productionRunsRestore,
            restoredToastKey: 'factory.productionRuns.restored',
          },
          PRODUCTION_CRUMB,
          {
            labelKey: 'factory.productionRuns.title',
            link: ['/production/production-runs'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `production-runs/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'production/production-runs/:id',
        canMatch: [permissionGuard(PERM.productionRunsView)],
        data: pageHead({
          crumbs: [
            PRODUCTION_CRUMB,
            {
              labelKey: 'factory.productionRuns.title',
              link: ['/production/production-runs'],
            },
          ],
          descriptionKey: 'factory.productionRuns.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/production/production-runs/production-run-details-page').then(
            (m) => m.ProductionRunDetailsPage,
          ),
      },

      // ===== quality control ==================================================
      // The laboratory: where every lot's `qcStatus: pending` becomes a
      // decision, and the policy that gates shipping on it.
      {
        path: 'quality/inspections',
        canMatch: [permissionGuard(PERM.qualityInspectionsView)],
        data: pageHead({
          crumbs: [
            QUALITY_CRUMB,
            {
              labelKey: 'factory.qualityInspections.title',
              link: ['/quality/inspections'],
            },
          ],
          descriptionKey: 'factory.qualityInspections.description',
          deleted: {
            link: '/quality/inspections/deleted',
            perm: PERM.qualityInspectionsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/quality/quality-inspections/quality-inspections-page').then(
            (m) => m.QualityInspectionsPage,
          ),
      },
      {
        path: 'quality/inspections/deleted',
        canMatch: [permissionGuard(PERM.qualityInspectionsViewDeleted)],
        data: deletedRecords(
          {
            api: QualityInspectionsDeletedApi,
            restorePerm: PERM.qualityInspectionsRestore,
            restoredToastKey: 'factory.qualityInspections.restored',
          },
          QUALITY_CRUMB,
          {
            labelKey: 'factory.qualityInspections.title',
            link: ['/quality/inspections'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `inspections/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'quality/inspections/:id',
        canMatch: [permissionGuard(PERM.qualityInspectionsView)],
        data: pageHead({
          crumbs: [
            QUALITY_CRUMB,
            { labelKey: 'factory.qualityInspections.title', link: ['/quality/inspections'] },
          ],
          descriptionKey: 'factory.qualityInspections.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/quality/quality-inspections/quality-inspection-details-page').then((m) => m.QualityInspectionDetailsPage),
      },

      {
        path: 'quality/settings',
        canMatch: [permissionGuard(PERM.qualitySettingsView)],
        data: pageHead({
          crumbs: [
            QUALITY_CRUMB,
            { labelKey: 'factory.qualitySettings.title', link: ['/quality/settings'] },
          ],
          descriptionKey: 'factory.qualitySettings.description',
        }),
        loadComponent: () =>
          import('./modules/quality/quality-settings/quality-settings-page').then(
            (m) => m.QualitySettingsPage,
          ),
      },

      // ===== slitting =========================================================
      // The pattern catalogue comes first: a cut may name one, and the form
      // fills its lines from it.
      {
        path: 'slitting/cutting-patterns',
        canMatch: [permissionGuard(PERM.cuttingPatternsView)],
        data: pageHead({
          crumbs: [
            SLITTING_CRUMB,
            {
              labelKey: 'factory.cuttingPatterns.title',
              link: ['/slitting/cutting-patterns'],
            },
          ],
          descriptionKey: 'factory.cuttingPatterns.description',
          deleted: {
            link: '/slitting/cutting-patterns/deleted',
            perm: PERM.cuttingPatternsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/slitting/cutting-patterns/cutting-patterns-page').then(
            (m) => m.CuttingPatternsPage,
          ),
      },
      {
        path: 'slitting/cutting-patterns/deleted',
        canMatch: [permissionGuard(PERM.cuttingPatternsViewDeleted)],
        data: deletedRecords(
          {
            api: CuttingPatternsApi,
            restorePerm: PERM.cuttingPatternsRestore,
            restoredToastKey: 'factory.cuttingPatterns.restored',
          },
          SLITTING_CRUMB,
          {
            labelKey: 'factory.cuttingPatterns.title',
            link: ['/slitting/cutting-patterns'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      {
        path: 'slitting/cutting-orders',
        canMatch: [permissionGuard(PERM.cuttingOrdersView)],
        data: pageHead({
          crumbs: [
            SLITTING_CRUMB,
            {
              labelKey: 'factory.cuttingOrders.title',
              link: ['/slitting/cutting-orders'],
            },
          ],
          descriptionKey: 'factory.cuttingOrders.description',
          deleted: {
            link: '/slitting/cutting-orders/deleted',
            perm: PERM.cuttingOrdersViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/slitting/cutting-orders/cutting-orders-page').then(
            (m) => m.CuttingOrdersPage,
          ),
      },
      {
        path: 'slitting/cutting-orders/deleted',
        canMatch: [permissionGuard(PERM.cuttingOrdersViewDeleted)],
        data: deletedRecords(
          {
            // The adapter, not the plain API: the shared restore screen renders
            // `code` + `name`, and a cut is known by the reel it destroyed.
            api: CuttingOrdersDeletedApi,
            restorePerm: PERM.cuttingOrdersRestore,
            restoredToastKey: 'factory.cuttingOrders.restored',
          },
          SLITTING_CRUMB,
          {
            labelKey: 'factory.cuttingOrders.title',
            link: ['/slitting/cutting-orders'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `cutting-orders/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'slitting/cutting-orders/:id',
        canMatch: [permissionGuard(PERM.cuttingOrdersView)],
        data: pageHead({
          crumbs: [
            SLITTING_CRUMB,
            { labelKey: 'factory.cuttingOrders.title', link: ['/slitting/cutting-orders'] },
          ],
          descriptionKey: 'factory.cuttingOrders.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/slitting/cutting-orders/cutting-order-details-page').then((m) => m.CuttingOrderDetailsPage),
      },

      // ===== sales, specifications and delivery ===============================
      // The order leads: it is the daily screen, and the specification behind it
      // is written once a year.
      {
        path: 'sales/orders',
        canMatch: [permissionGuard(PERM.salesOrdersView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            { labelKey: 'factory.salesOrders.title', link: ['/sales/orders'] },
          ],
          descriptionKey: 'factory.salesOrders.description',
          deleted: {
            link: '/sales/orders/deleted',
            perm: PERM.salesOrdersViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/sales/sales-orders/sales-orders-page').then(
            (m) => m.SalesOrdersPage,
          ),
      },
      {
        path: 'sales/orders/deleted',
        canMatch: [permissionGuard(PERM.salesOrdersViewDeleted)],
        data: deletedRecords(
          {
            api: SalesOrdersDeletedApi,
            restorePerm: PERM.salesOrdersRestore,
            restoredToastKey: 'factory.salesOrders.restored',
          },
          SALES_CRUMB,
          { labelKey: 'factory.salesOrders.title', link: ['/sales/orders'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `sales-orders/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'sales/sales-orders/:id',
        canMatch: [permissionGuard(PERM.salesOrdersView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            { labelKey: 'factory.salesOrders.title', link: ['/sales/sales-orders'] },
          ],
          descriptionKey: 'factory.salesOrders.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/sales/sales-orders/sales-order-details-page').then((m) => m.SalesOrderDetailsPage),
      },

      {
        path: 'sales/delivery-notes',
        canMatch: [permissionGuard(PERM.deliveryNotesView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            {
              labelKey: 'factory.deliveryNotes.title',
              link: ['/sales/delivery-notes'],
            },
          ],
          descriptionKey: 'factory.deliveryNotes.description',
          deleted: {
            link: '/sales/delivery-notes/deleted',
            perm: PERM.deliveryNotesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/sales/delivery-notes/delivery-notes-page').then(
            (m) => m.DeliveryNotesPage,
          ),
      },
      {
        path: 'sales/delivery-notes/deleted',
        canMatch: [permissionGuard(PERM.deliveryNotesViewDeleted)],
        data: deletedRecords(
          {
            api: DeliveryNotesDeletedApi,
            restorePerm: PERM.deliveryNotesRestore,
            restoredToastKey: 'factory.deliveryNotes.restored',
          },
          SALES_CRUMB,
          {
            labelKey: 'factory.deliveryNotes.title',
            link: ['/sales/delivery-notes'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `delivery-notes/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'sales/delivery-notes/:id',
        canMatch: [permissionGuard(PERM.deliveryNotesView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            { labelKey: 'factory.deliveryNotes.title', link: ['/sales/delivery-notes'] },
          ],
          descriptionKey: 'factory.deliveryNotes.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/sales/delivery-notes/delivery-note-details-page').then((m) => m.DeliveryNoteDetailsPage),
      },

      {
        path: 'sales/returns',
        canMatch: [permissionGuard(PERM.salesReturnsView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            { labelKey: 'factory.salesReturns.title', link: ['/sales/returns'] },
          ],
          descriptionKey: 'factory.salesReturns.description',
          deleted: {
            link: '/sales/returns/deleted',
            perm: PERM.salesReturnsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/sales/sales-returns/sales-returns-page').then(
            (m) => m.SalesReturnsPage,
          ),
      },
      {
        path: 'sales/returns/deleted',
        canMatch: [permissionGuard(PERM.salesReturnsViewDeleted)],
        data: deletedRecords(
          {
            // The adapter maps the REASON as the name: a deleted return is
            // recognised by what went wrong, which is the only thing that
            // distinguishes two of them.
            api: SalesReturnsDeletedApi,
            restorePerm: PERM.salesReturnsRestore,
            restoredToastKey: 'factory.salesReturns.restored',
          },
          SALES_CRUMB,
          { labelKey: 'factory.salesReturns.title', link: ['/sales/returns'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `sales-returns/deleted` is declared ABOVE this, or the literal
         * segment is parsed as an id and the deleted-records screen becomes
         * unreachable.
         */
        path: 'sales/sales-returns/:id',
        canMatch: [permissionGuard(PERM.salesReturnsView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            { labelKey: 'factory.salesReturns.title', link: ['/sales/sales-returns'] },
          ],
          descriptionKey: 'factory.salesReturns.pageDescription',
        }),
        loadComponent: () =>
          import('./modules/sales/sales-returns/sales-return-details-page').then((m) => m.SalesReturnDetailsPage),
      },

      {
        path: 'sales/product-specs',
        canMatch: [permissionGuard(PERM.productSpecsView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            {
              labelKey: 'factory.productSpecs.title',
              link: ['/sales/product-specs'],
            },
          ],
          descriptionKey: 'factory.productSpecs.description',
          deleted: {
            link: '/sales/product-specs/deleted',
            perm: PERM.productSpecsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/sales/product-specs/product-specs-page').then(
            (m) => m.ProductSpecsPage,
          ),
      },
      {
        path: 'sales/product-specs/deleted',
        canMatch: [permissionGuard(PERM.productSpecsViewDeleted)],
        data: deletedRecords(
          {
            api: ProductSpecsDeletedApi,
            restorePerm: PERM.productSpecsRestore,
            restoredToastKey: 'factory.productSpecs.restored',
          },
          SALES_CRUMB,
          {
            labelKey: 'factory.productSpecs.title',
            link: ['/sales/product-specs'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * The document, whole. The list opens this; the toolbar opens a create
         * dialog of four fields.
         *
         * A specification is NEGOTIATED rather than filled in: the customer and
         * the product are known when it is opened, and the tolerances arrive one
         * instrument at a time as the lab agrees each. Asking for all of it in a
         * dialog asks somebody to invent the parts they have not got, and an
         * invented tolerance is worse than an absent one because the line will be
         * trusted.
         *
         * Declared AFTER `/deleted`, which is a literal route: a `:id` above it
         * would match "deleted" as an id.
         */
        path: 'sales/product-specs/:id',
        canMatch: [permissionGuard(PERM.productSpecsView)],
        data: pageHead({
          crumbs: [
            SALES_CRUMB,
            {
              labelKey: 'factory.productSpecs.title',
              link: ['/sales/product-specs'],
            },
            { labelKey: 'factory.productSpecs.view' },
          ],
          descriptionKey: 'factory.productSpecs.viewDescription',
        }),
        loadComponent: () =>
          import(
            './modules/sales/product-specs/product-spec-details-page'
          ).then((m) => m.ProductSpecDetailsPage),
      },

      // ===== costing ==========================================================
      // The leaf: it reads the ledger, the runs and the catalogue, and writes
      // only its own sheets.
      {
        path: 'costing/cost-sheets',
        canMatch: [permissionGuard(PERM.costSheetsView)],
        data: pageHead({
          crumbs: [
            COSTING_CRUMB,
            { labelKey: 'factory.costSheets.title', link: ['/costing/cost-sheets'] },
          ],
          descriptionKey: 'factory.costSheets.description',
          deleted: {
            link: '/costing/cost-sheets/deleted',
            perm: PERM.costSheetsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/costing/cost-sheets/cost-sheets-page').then(
            (m) => m.CostSheetsPage,
          ),
      },
      {
        path: 'costing/cost-sheets/deleted',
        canMatch: [permissionGuard(PERM.costSheetsViewDeleted)],
        data: deletedRecords(
          {
            // The adapter names the ORDER: a sheet's own code is a counter, and
            // two of them side by side would be indistinguishable.
            api: CostSheetsDeletedApi,
            restorePerm: PERM.costSheetsRestore,
            restoredToastKey: 'factory.costSheets.restored',
          },
          COSTING_CRUMB,
          { labelKey: 'factory.costSheets.title', link: ['/costing/cost-sheets'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'costing/reports',
        canMatch: [permissionGuard(PERM.costSheetsView)],
        data: pageHead({
          crumbs: [
            COSTING_CRUMB,
            { labelKey: 'factory.costReports.title', link: ['/costing/reports'] },
          ],
          descriptionKey: 'factory.costReports.description',
        }),
        loadComponent: () =>
          import('./modules/costing/reports/cost-reports-page').then(
            (m) => m.CostReportsPage,
          ),
      },

      // ===== dashboards =======================================================
      // Gated on the RUNS module, which the production and waste tabs read. The
      // profitability tab is gated separately on the server and hides its own
      // button — a screen-level guard on the widest permission would lock a
      // production supervisor out of the two tabs they are entitled to.
      {
        path: 'dashboards',
        canMatch: [permissionGuard(PERM.productionRunsView)],
        data: pageHead({
          crumbs: [
            { labelKey: 'factory.dashboards.title', link: ['/dashboards'] },
          ],
          descriptionKey: 'factory.dashboards.description',
        }),
        loadComponent: () =>
          import('./modules/dashboards/dashboards-page').then((m) => m.DashboardsPage),
      },

      // ===== devices & the weighbridge ========================================
      // The register first: it is the screen anybody opens, and its status
      // strip answers "is anything down" before a profile is ever looked at.
      //
      // ORDER MATTERS. `devices/profiles` and `devices/deleted` are declared
      // ABOVE `devices/:id`, or the literal segment is parsed as an id and the
      // details page tries to load a device called "profiles".
      {
        path: 'devices',
        canMatch: [permissionGuard(PERM.devicesView)],
        data: pageHead({
          crumbs: [DEVICES_CRUMB],
          descriptionKey: 'factory.devices.description',
          deleted: {
            link: '/devices/deleted',
            perm: PERM.devicesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/devices/devices/devices-page').then((m) => m.DevicesPage),
      },
      {
        path: 'devices/profiles',
        canMatch: [permissionGuard(PERM.deviceProfilesView)],
        data: pageHead({
          crumbs: [DEVICES_CRUMB, { labelKey: 'factory.deviceProfiles.title' }],
          descriptionKey: 'factory.deviceProfiles.description',
          deleted: {
            link: '/devices/profiles/deleted',
            perm: PERM.deviceProfilesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/devices/device-profiles/device-profiles-page').then(
            (m) => m.DeviceProfilesPage,
          ),
      },
      {
        path: 'devices/profiles/deleted',
        canMatch: [permissionGuard(PERM.deviceProfilesViewDeleted)],
        data: deletedRecords(
          {
            api: DeviceProfilesDeletedApi,
            restorePerm: PERM.deviceProfilesRestore,
            restoredToastKey: 'factory.deviceProfiles.restored',
          },
          DEVICES_CRUMB,
          { labelKey: 'factory.deviceProfiles.title', link: ['/devices/profiles'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'devices/deleted',
        canMatch: [permissionGuard(PERM.devicesViewDeleted)],
        data: deletedRecords(
          {
            api: DevicesDeletedApi,
            restorePerm: PERM.devicesRestore,
            restoredToastKey: 'factory.devices.restored',
          },
          DEVICES_CRUMB,
          { labelKey: 'factory.devices.title', link: ['/devices'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        // The diagnostic ladder for one machine. Declared LAST of the
        // `devices/*` routes — see the note above.
        path: 'devices/:id',
        canMatch: [permissionGuard(PERM.devicesView)],
        data: pageHead({
          crumbs: [DEVICES_CRUMB, { labelKey: 'factory.devices.details' }],
          descriptionKey: 'factory.devices.detailsDescription',
        }),
        loadComponent: () =>
          import('./modules/devices/devices/device-details-page').then(
            (m) => m.DeviceDetailsPage,
          ),
      },

      // The gate screen is the operator's whole day, so it is the bare
      // `/weighbridge` path and the register lives underneath it — the
      // opposite of every other module here, where the list is the root.
      {
        path: 'weighbridge',
        canMatch: [permissionGuard(PERM.weighingTicketsView)],
        data: pageHead({
          crumbs: [WEIGHBRIDGE_CRUMB],
          descriptionKey: 'factory.weighbridge.description',
        }),
        loadComponent: () =>
          import('./modules/devices/weighbridge/weighbridge-page').then(
            (m) => m.WeighbridgePage,
          ),
      },
      {
        path: 'weighbridge/tickets',
        canMatch: [permissionGuard(PERM.weighingTicketsView)],
        data: pageHead({
          crumbs: [WEIGHBRIDGE_CRUMB, { labelKey: 'factory.weighbridge.registerTitle' }],
          descriptionKey: 'factory.weighbridge.registerDescription',
          deleted: {
            link: '/weighbridge/tickets/deleted',
            perm: PERM.weighingTicketsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/devices/weighbridge/weighing-tickets-page').then(
            (m) => m.WeighingTicketsPage,
          ),
      },
      {
        path: 'weighbridge/tickets/deleted',
        canMatch: [permissionGuard(PERM.weighingTicketsViewDeleted)],
        data: deletedRecords(
          {
            api: WeighingTicketsDeletedApi,
            restorePerm: PERM.weighingTicketsRestore,
            restoredToastKey: 'factory.weighbridge.restored',
          },
          WEIGHBRIDGE_CRUMB,
          {
            labelKey: 'factory.weighbridge.registerTitle',
            link: ['/weighbridge/tickets'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ===== maintenance & downtime ===========================================
      // The stoppage register first: it is the screen anybody opens, and its
      // board answers "what is down right now" before any report is run.
      {
        path: 'maintenance/downtime-events',
        canMatch: [permissionGuard(PERM.downtimeEventsView)],
        data: pageHead({
          crumbs: [
            MAINTENANCE_CRUMB,
            {
              labelKey: 'factory.downtimeEvents.title',
              link: ['/maintenance/downtime-events'],
            },
          ],
          descriptionKey: 'factory.downtimeEvents.description',
          deleted: {
            link: '/maintenance/downtime-events/deleted',
            perm: PERM.downtimeEventsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/maintenance/downtime-events/downtime-events-page').then(
            (m) => m.DowntimeEventsPage,
          ),
      },
      {
        path: 'maintenance/downtime-events/deleted',
        canMatch: [permissionGuard(PERM.downtimeEventsViewDeleted)],
        data: deletedRecords(
          {
            // A stoppage's own code is a counter; the adapter names the MACHINE,
            // which is what somebody restoring one recognises.
            api: DowntimeEventsDeletedApi,
            restorePerm: PERM.downtimeEventsRestore,
            restoredToastKey: 'factory.downtimeEvents.restored',
          },
          MAINTENANCE_CRUMB,
          {
            labelKey: 'factory.downtimeEvents.title',
            link: ['/maintenance/downtime-events'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'maintenance/maintenance-orders',
        canMatch: [permissionGuard(PERM.maintenanceOrdersView)],
        data: pageHead({
          crumbs: [
            MAINTENANCE_CRUMB,
            {
              labelKey: 'factory.maintenanceOrders.title',
              link: ['/maintenance/maintenance-orders'],
            },
          ],
          descriptionKey: 'factory.maintenanceOrders.description',
          deleted: {
            link: '/maintenance/maintenance-orders/deleted',
            perm: PERM.maintenanceOrdersViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/maintenance/maintenance-orders/maintenance-orders-page'
          ).then((m) => m.MaintenanceOrdersPage),
      },
      {
        path: 'maintenance/maintenance-orders/deleted',
        canMatch: [permissionGuard(PERM.maintenanceOrdersViewDeleted)],
        data: deletedRecords(
          {
            api: MaintenanceOrdersDeletedApi,
            restorePerm: PERM.maintenanceOrdersRestore,
            restoredToastKey: 'factory.maintenanceOrders.restored',
          },
          MAINTENANCE_CRUMB,
          {
            labelKey: 'factory.maintenanceOrders.title',
            link: ['/maintenance/maintenance-orders'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `maintenance-orders/deleted` is declared ABOVE this, or
         * the literal segment is parsed as an id and the deleted-records screen
         * becomes unreachable.
         */
        path: 'maintenance/maintenance-orders/:id',
        canMatch: [permissionGuard(PERM.maintenanceOrdersView)],
        data: pageHead({
          crumbs: [
            MAINTENANCE_CRUMB,
            {
              labelKey: 'factory.maintenanceOrders.title',
              link: ['/maintenance/maintenance-orders'],
            },
          ],
          descriptionKey: 'factory.maintenanceOrders.description',
        }),
        loadComponent: () =>
          import(
            './modules/maintenance/maintenance-orders/maintenance-order-details-page'
          ).then((m) => m.MaintenanceOrderDetailsPage),
      },
      {
        path: 'maintenance/downtime-reasons',
        canMatch: [permissionGuard(PERM.downtimeReasonsView)],
        data: pageHead({
          crumbs: [
            MAINTENANCE_CRUMB,
            {
              labelKey: 'factory.downtimeReasons.title',
              link: ['/maintenance/downtime-reasons'],
            },
          ],
          descriptionKey: 'factory.downtimeReasons.description',
          deleted: {
            link: '/maintenance/downtime-reasons/deleted',
            perm: PERM.downtimeReasonsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/maintenance/downtime-reasons/downtime-reasons-page').then(
            (m) => m.DowntimeReasonsPage,
          ),
      },
      {
        path: 'maintenance/downtime-reasons/deleted',
        canMatch: [permissionGuard(PERM.downtimeReasonsViewDeleted)],
        data: deletedRecords(
          {
            api: DowntimeReasonsDeletedApi,
            restorePerm: PERM.downtimeReasonsRestore,
            restoredToastKey: 'factory.downtimeReasons.restored',
          },
          MAINTENANCE_CRUMB,
          {
            labelKey: 'factory.downtimeReasons.title',
            link: ['/maintenance/downtime-reasons'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        // Gated on the EVENTS module's view: a report is a way of reading the
        // rows it aggregates, so a code of its own could be granted without them.
        path: 'maintenance/reports',
        canMatch: [permissionGuard(PERM.downtimeEventsView)],
        data: pageHead({
          crumbs: [
            MAINTENANCE_CRUMB,
            {
              labelKey: 'factory.maintenanceReports.title',
              link: ['/maintenance/reports'],
            },
          ],
          descriptionKey: 'factory.maintenanceReports.description',
        }),
        loadComponent: () =>
          import('./modules/maintenance/reports/maintenance-reports-page').then(
            (m) => m.MaintenanceReportsPage,
          ),
      },

      // ===== human resources ==================================================
      // The organisation is set up first: an employee needs a department, and
      // their section and position are validated against it as a set.
      {
        path: 'hr/departments',
        canMatch: [permissionGuard(PERM.departmentsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.departments.title', link: ['/hr/departments'] }],
          descriptionKey: 'factory.departments.description',
          deleted: {
            link: '/hr/departments/deleted',
            perm: PERM.departmentsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/organization/departments-page').then((m) => m.DepartmentsPage),
      },
      {
        path: 'hr/departments/deleted',
        canMatch: [permissionGuard(PERM.departmentsViewDeleted)],
        data: deletedRecords(
          {
            api: DepartmentsApi,
            restorePerm: PERM.departmentsRestore,
            restoredToastKey: 'factory.departments.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.departments.title', link: ['/hr/departments'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/sections',
        canMatch: [permissionGuard(PERM.sectionsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.sections.title', link: ['/hr/sections'] }],
          descriptionKey: 'factory.sections.description',
          deleted: {
            link: '/hr/sections/deleted',
            perm: PERM.sectionsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/organization/sections-page').then((m) => m.SectionsPage),
      },
      {
        path: 'hr/sections/deleted',
        canMatch: [permissionGuard(PERM.sectionsViewDeleted)],
        data: deletedRecords(
          {
            api: SectionsApi,
            restorePerm: PERM.sectionsRestore,
            restoredToastKey: 'factory.sections.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.sections.title', link: ['/hr/sections'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/positions',
        canMatch: [permissionGuard(PERM.positionsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.positions.title', link: ['/hr/positions'] }],
          descriptionKey: 'factory.positions.description',
          deleted: {
            link: '/hr/positions/deleted',
            perm: PERM.positionsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/organization/positions-page').then((m) => m.PositionsPage),
      },
      {
        path: 'hr/positions/deleted',
        canMatch: [permissionGuard(PERM.positionsViewDeleted)],
        data: deletedRecords(
          {
            api: PositionsApi,
            restorePerm: PERM.positionsRestore,
            restoredToastKey: 'factory.positions.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.positions.title', link: ['/hr/positions'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/shifts',
        canMatch: [permissionGuard(PERM.shiftsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.shifts.title', link: ['/hr/shifts'] }],
          descriptionKey: 'factory.shifts.description',
          deleted: {
            link: '/hr/shifts/deleted',
            perm: PERM.shiftsViewDeleted,
          },
        }),
        loadComponent: () => import('./modules/hr/shifts/shifts-page').then((m) => m.ShiftsPage),
      },
      {
        path: 'hr/shifts/deleted',
        canMatch: [permissionGuard(PERM.shiftsViewDeleted)],
        data: deletedRecords(
          {
            api: ShiftsApi,
            restorePerm: PERM.shiftsRestore,
            restoredToastKey: 'factory.shifts.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.shifts.title', link: ['/hr/shifts'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/shift-assignments',
        canMatch: [permissionGuard(PERM.shiftAssignmentsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.shiftAssignments.title', link: ['/hr/shift-assignments'] },
          ],
          descriptionKey: 'factory.shiftAssignments.description',
          deleted: {
            link: '/hr/shift-assignments/deleted',
            perm: PERM.shiftAssignmentsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/shift-assignments/shift-assignments-page').then(
            (m) => m.ShiftAssignmentsPage,
          ),
      },
      {
        /*
         * Its own screen, not the shared restore queue: that one renders a code
         * and a name, and a dated period has neither — the same reason users
         * and roles do not reuse it either.
         */
        path: 'hr/shift-assignments/deleted',
        canMatch: [permissionGuard(PERM.shiftAssignmentsViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.shiftAssignments.title', link: ['/hr/shift-assignments'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/shift-assignments/deleted-shift-assignments-page').then(
            (m) => m.DeletedShiftAssignmentsPage,
          ),
      },
      {
        path: 'hr/attendance',
        canMatch: [permissionGuard(PERM.attendanceView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.attendance.title', link: ['/hr/attendance'] }],
          descriptionKey: 'factory.attendance.description',
          deleted: {
            link: '/hr/attendance/deleted',
            perm: PERM.attendanceViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/attendance/attendance-page').then((m) => m.AttendancePage),
      },
      {
        path: 'hr/attendance/summary',
        canMatch: [permissionGuard(PERM.attendanceView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.attendance.title', link: ['/hr/attendance'] },
            { labelKey: 'factory.attendanceSummary.title' },
          ],
          descriptionKey: 'factory.attendanceSummary.description',
        }),
        loadComponent: () =>
          import('./modules/hr/attendance/attendance-summary-page').then(
            (m) => m.AttendanceSummaryPage,
          ),
      },
      {
        path: 'hr/attendance/import',
        canMatch: [permissionGuard(PERM.attendanceCreate)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.attendance.title', link: ['/hr/attendance'] },
            { labelKey: 'factory.punchImport.title' },
          ],
          descriptionKey: 'factory.punchImport.description',
        }),
        loadComponent: () =>
          import('./modules/hr/attendance/punch-import-page').then((m) => m.PunchImportPage),
      },
      {
        path: 'hr/attendance/day-sheet',
        canMatch: [permissionGuard(PERM.attendanceCreate)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.attendance.title', link: ['/hr/attendance'] },
            { labelKey: 'factory.daySheet.title' },
          ],
          descriptionKey: 'factory.daySheet.description',
        }),
        loadComponent: () =>
          import('./modules/hr/attendance/day-sheet-page').then((m) => m.DaySheetPage),
      },
      {
        /*
         * Its own screen, like the timeline's: the shared restore queue renders
         * a code and a name, and a day has neither. It also matters more here —
         * a deleted day still holds its slot in the unique index, so restoring
         * is the only way to bring one back.
         */
        path: 'hr/attendance/deleted',
        canMatch: [permissionGuard(PERM.attendanceViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.attendance.title', link: ['/hr/attendance'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/attendance/deleted-attendance-page').then(
            (m) => m.DeletedAttendancePage,
          ),
      },
      // ----- leave --------------------------------------------------------------
      {
        path: 'hr/leave-types',
        canMatch: [permissionGuard(PERM.leaveTypesView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.leaveTypes.title', link: ['/hr/leave-types'] }],
          descriptionKey: 'factory.leaveTypes.description',
          deleted: {
            link: '/hr/leave-types/deleted',
            perm: PERM.leaveTypesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/leaves/leave-types-page').then((m) => m.LeaveTypesPage),
      },
      {
        path: 'hr/leave-types/deleted',
        canMatch: [permissionGuard(PERM.leaveTypesViewDeleted)],
        data: deletedRecords(
          {
            api: LeaveTypesApi,
            restorePerm: PERM.leaveTypesRestore,
            restoredToastKey: 'factory.leaveTypes.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.leaveTypes.title', link: ['/hr/leave-types'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/leave-balances',
        canMatch: [permissionGuard(PERM.leaveBalancesView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.leaveBalances.title', link: ['/hr/leave-balances'] },
          ],
          descriptionKey: 'factory.leaveBalances.description',
          deleted: {
            link: '/hr/leave-balances/deleted',
            perm: PERM.leaveBalancesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/leaves/leave-balances-page').then((m) => m.LeaveBalancesPage),
      },
      {
        path: 'hr/leave-balances/deleted',
        canMatch: [permissionGuard(PERM.leaveBalancesViewDeleted)],
        // Own screen: a balance has neither a code nor a name.
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.leaveBalances.title', link: ['/hr/leave-balances'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/leaves/deleted-leave-balances-page').then(
            (m) => m.DeletedLeaveBalancesPage,
          ),
      },
      {
        path: 'hr/leave-requests',
        canMatch: [permissionGuard(PERM.leaveRequestsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.leaveRequests.title', link: ['/hr/leave-requests'] },
          ],
          descriptionKey: 'factory.leaveRequests.description',
          deleted: {
            link: '/hr/leave-requests/deleted',
            perm: PERM.leaveRequestsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/leaves/leave-requests-page').then((m) => m.LeaveRequestsPage),
      },
      {
        // The approval queue — the same screen against the narrower endpoint.
        path: 'hr/leave-requests/pending',
        canMatch: [permissionGuard(PERM.leaveRequestsView)],
        data: {
          ...pageHead({
            crumbs: [
              HR_CRUMB,
              { labelKey: 'factory.leaveRequests.title', link: ['/hr/leave-requests'] },
              { labelKey: 'factory.leaveRequests.queue' },
            ],
            descriptionKey: 'factory.leaveRequests.queueDescription',
          }),
          pendingOnly: true,
        },
        loadComponent: () =>
          import('./modules/hr/leaves/leave-requests-page').then((m) => m.LeaveRequestsPage),
      },
      {
        path: 'hr/leave-requests/deleted',
        canMatch: [permissionGuard(PERM.leaveRequestsViewDeleted)],
        // Own screen: a request has a code but no name, and the decision on it
        // is what is worth seeing in a restore queue.
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.leaveRequests.title', link: ['/hr/leave-requests'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/leaves/deleted-leave-requests-page').then(
            (m) => m.DeletedLeaveRequestsPage,
          ),
      },
      // ----- overtime -----------------------------------------------------------
      {
        path: 'hr/overtime',
        canMatch: [permissionGuard(PERM.overtimeView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.overtime.title', link: ['/hr/overtime'] }],
          descriptionKey: 'factory.overtime.description',
          deleted: {
            link: '/hr/overtime/deleted',
            perm: PERM.overtimeViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/overtime/overtime-page').then((m) => m.OvertimePage),
      },
      {
        path: 'hr/overtime/pending',
        canMatch: [permissionGuard(PERM.overtimeView)],
        data: {
          ...pageHead({
            crumbs: [
              HR_CRUMB,
              { labelKey: 'factory.overtime.title', link: ['/hr/overtime'] },
              { labelKey: 'factory.overtime.queue' },
            ],
            descriptionKey: 'factory.overtime.queueDescription',
          }),
          pendingOnly: true,
        },
        loadComponent: () =>
          import('./modules/hr/overtime/overtime-page').then((m) => m.OvertimePage),
      },
      {
        // Own screen: a claim has a code but no name.
        path: 'hr/overtime/deleted',
        canMatch: [permissionGuard(PERM.overtimeViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.overtime.title', link: ['/hr/overtime'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/overtime/deleted-overtime-page').then((m) => m.DeletedOvertimePage),
      },
      // ----- payroll ------------------------------------------------------------
      {
        path: 'hr/payroll',
        canMatch: [permissionGuard(PERM.payrollPeriodsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.payrollPeriods.title', link: ['/hr/payroll'] }],
          descriptionKey: 'factory.payrollPeriods.description',
          deleted: {
            link: '/hr/payroll/deleted',
            perm: PERM.payrollPeriodsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/payroll-periods-page').then((m) => m.PayrollPeriodsPage),
      },
      {
        path: 'hr/payroll/deleted',
        canMatch: [permissionGuard(PERM.payrollPeriodsViewDeleted)],
        // A period has a name, so the shared restore screen fits it.
        data: deletedRecords(
          {
            api: PayrollPeriodsApi,
            restorePerm: PERM.payrollPeriodsRestore,
            restoredToastKey: 'factory.payrollPeriods.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.payrollPeriods.title', link: ['/hr/payroll'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        // One run's payslips. Read-only — see the component note.
        path: 'hr/payroll/:id',
        canMatch: [permissionGuard(PERM.employeePayrollsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.payrollPeriods.title', link: ['/hr/payroll'] },
            { labelKey: 'factory.payrollLines.title' },
          ],
          descriptionKey: 'factory.payrollLines.description',
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/payroll-lines-page').then((m) => m.PayrollLinesPage),
      },
      {
        path: 'hr/payroll-inputs',
        canMatch: [permissionGuard(PERM.payrollInputsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.payrollInputs.title', link: ['/hr/payroll-inputs'] },
          ],
          descriptionKey: 'factory.payrollInputs.description',
          deleted: {
            link: '/hr/payroll-inputs/deleted',
            perm: PERM.payrollInputsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/payroll-inputs-page').then((m) => m.PayrollInputsPage),
      },
      {
        path: 'hr/payroll-inputs/summary',
        canMatch: [permissionGuard(PERM.payrollInputsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.payrollInputs.title', link: ['/hr/payroll-inputs'] },
            { labelKey: 'factory.payrollInputs.summary' },
          ],
          descriptionKey: 'factory.payrollInputs.summaryDescription',
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/payroll-inputs-summary-page').then(
            (m) => m.PayrollInputsSummaryPage,
          ),
      },
      {
        path: 'hr/payroll-inputs/deleted',
        canMatch: [permissionGuard(PERM.payrollInputsViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.payrollInputs.title', link: ['/hr/payroll-inputs'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/deleted-payroll-inputs-page').then(
            (m) => m.DeletedPayrollInputsPage,
          ),
      },
      {
        path: 'hr/advances',
        canMatch: [permissionGuard(PERM.advancesView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.advances.title', link: ['/hr/advances'] }],
          descriptionKey: 'factory.advances.description',
          deleted: {
            link: '/hr/advances/deleted',
            perm: PERM.advancesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/advances-page').then((m) => m.AdvancesPage),
      },
      {
        path: 'hr/advances/deleted',
        canMatch: [permissionGuard(PERM.advancesViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.advances.title', link: ['/hr/advances'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/deleted-advances-page').then((m) => m.DeletedAdvancesPage),
      },
      {
        path: 'hr/deductions',
        canMatch: [permissionGuard(PERM.deductionsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.deductions.title', link: ['/hr/deductions'] }],
          descriptionKey: 'factory.deductions.description',
          deleted: {
            link: '/hr/deductions/deleted',
            perm: PERM.deductionsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/deductions-page').then((m) => m.DeductionsPage),
      },
      {
        path: 'hr/deductions/deleted',
        canMatch: [permissionGuard(PERM.deductionsViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.deductions.title', link: ['/hr/deductions'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/payroll/deleted-deductions-page').then(
            (m) => m.DeletedDeductionsPage,
          ),
      },
      // ----- documents and reports ----------------------------------------------
      {
        path: 'hr/documents',
        canMatch: [permissionGuard(PERM.employeeDocumentsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.documents.title', link: ['/hr/documents'] }],
          descriptionKey: 'factory.documents.description',
          deleted: {
            link: '/hr/documents/deleted',
            perm: PERM.employeeDocumentsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/documents/documents-page').then((m) => m.DocumentsPage),
      },
      {
        path: 'hr/documents/expiring',
        canMatch: [permissionGuard(PERM.employeeDocumentsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.documents.title', link: ['/hr/documents'] },
            { labelKey: 'factory.documents.expiring' },
          ],
          descriptionKey: 'factory.documents.expiringDescription',
        }),
        loadComponent: () =>
          import('./modules/hr/documents/expiring-documents-page').then(
            (m) => m.ExpiringDocumentsPage,
          ),
      },
      {
        // Own screen: a document has a code but no name.
        path: 'hr/documents/deleted',
        canMatch: [permissionGuard(PERM.employeeDocumentsViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.documents.title', link: ['/hr/documents'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/documents/deleted-documents-page').then(
            (m) => m.DeletedDocumentsPage,
          ),
      },
      {
        /*
         * Guarded on `erp_employees:view`, which is what the dashboard endpoint
         * itself requires. There is deliberately no `reports:*` code — a
         * separate one would be a way to see salary totals without holding
         * `erp_employee_payrolls:view`.
         */
        path: 'hr/reports',
        canMatch: [permissionGuard(PERM.employeesView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.reports.title', link: ['/hr/reports'] }],
          descriptionKey: 'factory.reports.description',
        }),
        loadComponent: () =>
          import('./modules/hr/reports/hr-reports-page').then((m) => m.HrReportsPage),
      },
      /*
       * One route per report, rather than tabs on the overview.
       *
       * Each is guarded on the code its own endpoint requires — headcount on
       * employees, liability on leave balances, payroll on employee payrolls —
       * which tabs inside a single route could not do: they would all sit behind
       * one guard and hand a storekeeper a payroll tab that 403s. Each also
       * carries its own filters (a year and a department for the liability, a
       * period for payroll, none for headcount), which is what made a single
       * filter row on the old page half-applicable to whatever you were reading.
       *
       * The fourth report, expiring documents, already had its own screen at
       * `/hr/documents/expiring`; the overview links there rather than repeating
       * it.
       */
      {
        path: 'hr/reports/headcount',
        canMatch: [permissionGuard(PERM.employeesView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.reports.title', link: ['/hr/reports'] },
            { labelKey: 'factory.reports.headcount' },
          ],
          descriptionKey: 'factory.reports.headcountDescription',
        }),
        loadComponent: () =>
          import('./modules/hr/reports/headcount-report-page').then(
            (m) => m.HeadcountReportPage,
          ),
      },
      {
        path: 'hr/reports/leave-liability',
        canMatch: [permissionGuard(PERM.leaveBalancesView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.reports.title', link: ['/hr/reports'] },
            { labelKey: 'factory.reports.leaveLiability' },
          ],
          descriptionKey: 'factory.reports.liabilityDescription',
        }),
        loadComponent: () =>
          import('./modules/hr/reports/leave-liability-report-page').then(
            (m) => m.LeaveLiabilityReportPage,
          ),
      },
      {
        path: 'hr/reports/payroll',
        canMatch: [permissionGuard(PERM.employeePayrollsView)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.reports.title', link: ['/hr/reports'] },
            { labelKey: 'factory.reports.payrollByDepartment' },
          ],
          descriptionKey: 'factory.reports.payrollDescription',
        }),
        loadComponent: () =>
          import('./modules/hr/reports/payroll-report-page').then((m) => m.PayrollReportPage),
      },
      // ----- capture devices ----------------------------------------------------
      {
        path: 'hr/devices',
        canMatch: [permissionGuard(PERM.attendanceDevicesView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.attendanceDevices.title', link: ['/hr/devices'] }],
          descriptionKey: 'factory.attendanceDevices.description',
          deleted: {
            link: '/hr/devices/deleted',
            perm: PERM.attendanceDevicesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/devices/devices-page').then((m) => m.DevicesPage),
      },
      {
        path: 'hr/devices/deleted',
        canMatch: [permissionGuard(PERM.attendanceDevicesViewDeleted)],
        data: pageHead({
          crumbs: [
            HR_CRUMB,
            { labelKey: 'factory.attendanceDevices.title', link: ['/hr/devices'] },
            { labelKey: 'factory.deleted.title' },
          ],
        }),
        loadComponent: () =>
          import('./modules/hr/devices/deleted-devices-page').then((m) => m.DeletedDevicesPage),
      },
      {
        path: 'hr/employees',
        canMatch: [permissionGuard(PERM.employeesView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.employees.title', link: ['/hr/employees'] }],
          descriptionKey: 'factory.employees.description',
          deleted: {
            link: '/hr/employees/deleted',
            perm: PERM.employeesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/hr/employees/employees-page').then((m) => m.EmployeesPage),
      },
      {
        path: 'hr/employees/deleted',
        canMatch: [permissionGuard(PERM.employeesViewDeleted)],
        data: deletedRecords(
          {
            api: EmployeesApi,
            restorePerm: PERM.employeesRestore,
            restoredToastKey: 'factory.employees.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.employees.title', link: ['/hr/employees'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * One employee, whole. Declared BELOW `/deleted` because Angular matches
         * in declaration order and `:id` would otherwise swallow the literal
         * segment, leaving the restore queue unreachable — the same trap the
         * backend hits with `/bulk` under `/:id`.
         *
         * Gated on `employeesView` alone: each tab checks its own code inside
         * the page and is simply absent without it, so a supervisor who may see
         * attendance and not payroll gets the tabs they are entitled to rather
         * than a 403 on the whole person.
         */
        path: 'hr/employees/:id',
        canMatch: [permissionGuard(PERM.employeesView)],
        // The page appends the person's name to the trail once it loads.
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.employees.title', link: ['/hr/employees'] }],
        }),
        loadComponent: () =>
          import('./modules/hr/employees/employee-profile-page').then(
            (m) => m.EmployeeProfilePage,
          ),
      },
      {
        /*
         * Your own inbox. NO PERMISSION GUARD, deliberately: every endpoint
         * behind it is scoped to the signed-in user by the token, so these are
         * the reader's own messages. A grantable code on your own inbox would
         * mean an administrator could lock you out of things addressed to you.
         */
        path: 'notifications',
        data: pageHead({
          crumbs: [{ labelKey: 'factory.notifications.title' }],
          descriptionKey: 'factory.notifications.description',
        }),
        loadComponent: () =>
          import('./modules/notifications/notifications-page').then(
            (m) => m.NotificationsPage,
          ),
      },
      {
        /*
         * My own notification settings.
         *
         * No permission guard, for the same reason as the inbox: the endpoint
         * takes the user from the token, so these are YOUR settings and nobody
         * else can reach them. A grantable code here would let an administrator
         * decide what you are allowed to be told about.
         *
         * Declared AFTER `notifications` and that is fine — neither is
         * parameterised, so there is no `:id` to swallow the literal segment.
         */
        path: 'notifications/preferences',
        data: pageHead({
          crumbs: [
            { labelKey: 'factory.notifications.title', link: ['/notifications'] },
            { labelKey: 'factory.notifications.preferences' },
          ],
          descriptionKey: 'factory.notifications.categoriesHint',
        }),
        loadComponent: () =>
          import('./modules/notifications/notification-preferences-page').then(
            (m) => m.NotificationPreferencesPage,
          ),
      },
      // ----- the audit trail ----------------------------------------------------
      {
        path: 'audit-logs',
        canMatch: [permissionGuard(PERM.auditLogsView)],
        data: pageHead({
          crumbs: [
            SETTINGS_CRUMB,
            { labelKey: 'factory.audit.title', link: ['/audit-logs'] },
          ],
          descriptionKey: 'factory.audit.description',
        }),
        loadComponent: () =>
          import('./modules/audit/audit-logs-page').then((m) => m.AuditLogsPage),
      },
      // ----- factory staff ----------------------------------------------------
      {
        path: 'users',
        canMatch: [permissionGuard(PERM.usersView)],
        data: pageHead({
          crumbs: [SETTINGS_CRUMB, { labelKey: 'factory.users.title', link: ['/users'] }],
          descriptionKey: 'factory.users.description',
          deleted: {
            link: '/users/deleted',
            perm: PERM.usersViewDeleted,
          },
        }),
        loadComponent: () => import('./modules/users/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'users/deleted',
        canMatch: [permissionGuard(PERM.usersViewDeleted)],
        data: pageHead({
          crumbs: [
            SETTINGS_CRUMB,
            { labelKey: 'factory.users.title', link: ['/users'] },
            { labelKey: 'factory.users.deletedTitle' },
          ],
          descriptionKey: 'factory.users.noDeletedHint',
        }),
        loadComponent: () =>
          import('./modules/users/deleted-users-page').then((m) => m.DeletedUsersPage),
      },

      // ----- roles ------------------------------------------------------------
      {
        path: 'roles',
        canMatch: [permissionGuard(PERM.rolesView)],
        data: pageHead({
          crumbs: [SETTINGS_CRUMB, { labelKey: 'factory.roles.title', link: ['/roles'] }],
          descriptionKey: 'factory.roles.description',
          deleted: {
            link: '/roles/deleted',
            perm: PERM.rolesViewDeleted,
          },
        }),
        loadComponent: () => import('./modules/roles/roles-page').then((m) => m.RolesPage),
      },
      {
        path: 'roles/deleted',
        canMatch: [permissionGuard(PERM.rolesViewDeleted)],
        data: pageHead({
          crumbs: [
            SETTINGS_CRUMB,
            { labelKey: 'factory.roles.title', link: ['/roles'] },
            { labelKey: 'factory.roles.deletedTitle' },
          ],
          descriptionKey: 'factory.roles.noDeletedHint',
        }),
        loadComponent: () =>
          import('./modules/roles/deleted-roles-page').then((m) => m.DeletedRolesPage),
      },


      // ===== accounting =======================================================
      /*
       * The books. Four areas, and the same rule as the HR reports: each screen
       * is guarded on the code its own endpoints require, never on a
       * `reports:*` code of its own — the four report routes read the JOURNAL,
       * so they carry `journalEntriesView`.
       *
       * `/accounting` is the landing screen. It is guarded on the same code,
       * because its one call is `/accounting-reports/dashboard`.
       */
      {
        path: 'accounting',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [ACCOUNTING_CRUMB],
          descriptionKey: 'factory.accounting.description',
        }),
        loadComponent: () =>
          import('./modules/accounting/reports/accounting-overview-page').then(
            (m) => m.AccountingOverviewPage,
          ),
      },

      // ----- chart of accounts ------------------------------------------------
      {
        path: 'accounting/accounts',
        canMatch: [permissionGuard(PERM.accountsView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.accounts.title', link: ['/accounting/accounts'] },
          ],
          descriptionKey: 'factory.accounts.description',
          deleted: {
            link: '/accounting/accounts/deleted',
            perm: PERM.accountsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/accounts/chart-of-accounts-page').then(
            (m) => m.ChartOfAccountsPage,
          ),
      },
      {
        path: 'accounting/accounts/deleted',
        canMatch: [permissionGuard(PERM.accountsViewDeleted)],
        data: deletedRecords(
          {
            api: AccountsApi,
            restorePerm: PERM.accountsRestore,
            restoredToastKey: 'factory.accounts.restored',
          },
          ACCOUNTING_CRUMB,
          { labelKey: 'factory.accounts.title', link: ['/accounting/accounts'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- fiscal years -----------------------------------------------------
      {
        path: 'accounting/fiscal-years',
        canMatch: [permissionGuard(PERM.fiscalYearsView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.fiscalYears.title', link: ['/accounting/fiscal-years'] },
          ],
          descriptionKey: 'factory.fiscalYears.description',
          deleted: {
            link: '/accounting/fiscal-years/deleted',
            perm: PERM.fiscalYearsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/fiscal-years/fiscal-years-page').then(
            (m) => m.FiscalYearsPage,
          ),
      },
      {
        // Above `:id`, or the literal segment is parsed as an id — the same trap
        // the backend hits with `/bulk` under `/:id`.
        path: 'accounting/fiscal-years/deleted',
        canMatch: [permissionGuard(PERM.fiscalYearsViewDeleted)],
        data: deletedRecords(
          {
            api: FiscalYearsApi,
            restorePerm: PERM.fiscalYearsRestore,
            restoredToastKey: 'factory.fiscalYears.restored',
          },
          ACCOUNTING_CRUMB,
          { labelKey: 'factory.fiscalYears.title', link: ['/accounting/fiscal-years'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        // The closing screen: one year, its twelve months, and the locks.
        path: 'accounting/fiscal-years/:id',
        canMatch: [permissionGuard(PERM.fiscalYearsView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.fiscalYears.title', link: ['/accounting/fiscal-years'] },
          ],
          descriptionKey: 'factory.fiscalYears.periodsDescription',
        }),
        loadComponent: () =>
          import('./modules/accounting/fiscal-years/fiscal-year-overview-page').then(
            (m) => m.FiscalYearOverviewPage,
          ),
      },

      // ----- the journal ------------------------------------------------------
      {
        path: 'accounting/journal-entries',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.journal.title', link: ['/accounting/journal-entries'] },
          ],
          descriptionKey: 'factory.journal.description',
          deleted: {
            link: '/accounting/journal-entries/deleted',
            perm: PERM.journalEntriesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/journal/journal-entries-page').then(
            (m) => m.JournalEntriesPage,
          ),
      },
      {
        path: 'accounting/journal-entries/deleted',
        canMatch: [permissionGuard(PERM.journalEntriesViewDeleted)],
        data: deletedRecords(
          {
            // The adapter, not the plain client: the shared screen reads
            // `name`, and an entry has a description instead.
            api: JournalEntriesDeletedApi,
            restorePerm: PERM.journalEntriesRestore,
            restoredToastKey: 'factory.journal.restored',
          },
          ACCOUNTING_CRUMB,
          { labelKey: 'factory.journal.title', link: ['/accounting/journal-entries'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- settings ---------------------------------------------------------
      {
        /*
         * Its own permission, not the chart's: this page decides which account
         * every automatic entry lands on, which is a wider grant than editing
         * one account.
         */
        path: 'accounting/settings',
        canMatch: [permissionGuard(PERM.accountingSettingsView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.accountingSettings.title' },
          ],
          descriptionKey: 'factory.accountingSettings.description',
        }),
        loadComponent: () =>
          import('./modules/accounting/settings/accounting-settings-page').then(
            (m) => m.AccountingSettingsPage,
          ),
      },

      // ----- receivables and payables -----------------------------------------
      /*
       * Its own area rather than a corner of Accounting: an accounts clerk lives
       * here all day and never opens the chart, and the two aging screens are
       * the first thing they look at each morning.
       */
      {
        path: 'receivables/purchase-invoices',
        canMatch: [permissionGuard(PERM.purchaseInvoicesView)],
        data: pageHead({
          crumbs: [
            RECEIVABLES_CRUMB,
            {
              labelKey: 'factory.purchaseInvoices.title',
              link: ['/receivables/purchase-invoices'],
            },
          ],
          descriptionKey: 'factory.purchaseInvoices.description',
          deleted: {
            link: '/receivables/purchase-invoices/deleted',
            perm: PERM.purchaseInvoicesViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/receivables/purchase-invoices/purchase-invoices-page'
          ).then((m) => m.PurchaseInvoicesPage),
      },
      {
        path: 'receivables/purchase-invoices/deleted',
        canMatch: [permissionGuard(PERM.purchaseInvoicesViewDeleted)],
        data: deletedRecords(
          {
            api: PurchaseInvoicesDeletedApi,
            restorePerm: PERM.purchaseInvoicesRestore,
            restoredToastKey: 'factory.purchaseInvoices.restored',
          },
          RECEIVABLES_CRUMB,
          {
            labelKey: 'factory.purchaseInvoices.title',
            link: ['/receivables/purchase-invoices'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * ORDER MATTERS. `purchase-invoices/deleted` is declared ABOVE this, or
         * the literal segment is parsed as an id and the deleted-records screen
         * becomes unreachable.
         */
        path: 'receivables/purchase-invoices/:id',
        canMatch: [permissionGuard(PERM.purchaseInvoicesView)],
        data: pageHead({
          crumbs: [
            RECEIVABLES_CRUMB,
            {
              labelKey: 'factory.purchaseInvoices.title',
              link: ['/receivables/purchase-invoices'],
            },
          ],
          descriptionKey: 'factory.purchaseInvoices.description',
        }),
        loadComponent: () =>
          import(
            './modules/receivables/purchase-invoices/purchase-invoice-details-page'
          ).then((m) => m.PurchaseInvoiceDetailsPage),
      },
      {
        path: 'receivables/sales-invoices',
        canMatch: [permissionGuard(PERM.salesInvoicesView)],
        data: pageHead({
          crumbs: [
            RECEIVABLES_CRUMB,
            {
              labelKey: 'factory.salesInvoices.title',
              link: ['/receivables/sales-invoices'],
            },
          ],
          descriptionKey: 'factory.salesInvoices.description',
          deleted: {
            link: '/receivables/sales-invoices/deleted',
            perm: PERM.salesInvoicesViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/receivables/sales-invoices/sales-invoices-page'
          ).then((m) => m.SalesInvoicesPage),
      },
      {
        path: 'receivables/sales-invoices/deleted',
        canMatch: [permissionGuard(PERM.salesInvoicesViewDeleted)],
        data: deletedRecords(
          {
            api: SalesInvoicesDeletedApi,
            restorePerm: PERM.salesInvoicesRestore,
            restoredToastKey: 'factory.salesInvoices.restored',
          },
          RECEIVABLES_CRUMB,
          {
            labelKey: 'factory.salesInvoices.title',
            link: ['/receivables/sales-invoices'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'receivables/payments',
        canMatch: [permissionGuard(PERM.paymentsView)],
        data: pageHead({
          crumbs: [
            RECEIVABLES_CRUMB,
            {
              labelKey: 'factory.payments.title',
              link: ['/receivables/payments'],
            },
          ],
          descriptionKey: 'factory.payments.description',
          deleted: {
            link: '/receivables/payments/deleted',
            perm: PERM.paymentsViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/receivables/payments/payments-page').then(
            (m) => m.PaymentsPage,
          ),
      },
      {
        path: 'receivables/payments/deleted',
        canMatch: [permissionGuard(PERM.paymentsViewDeleted)],
        data: deletedRecords(
          {
            api: PaymentsDeletedApi,
            restorePerm: PERM.paymentsRestore,
            restoredToastKey: 'factory.payments.restored',
          },
          RECEIVABLES_CRUMB,
          {
            labelKey: 'factory.payments.title',
            link: ['/receivables/payments'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      /*
       * Both aging screens are the SAME component; the route's own data says
       * which direction. The two questions have identical shape, and two
       * components would be one table written twice.
       */
      {
        path: 'receivables/receivables-aging',
        canMatch: [permissionGuard(PERM.salesInvoicesView)],
        data: {
          ...pageHead({
            crumbs: [
              RECEIVABLES_CRUMB,
              { labelKey: 'factory.aging.receivablesTitle' },
            ],
            descriptionKey: 'factory.aging.receivablesDescription',
          }),
          agingDirection: 'receivables',
        },
        loadComponent: () =>
          import('./modules/receivables/aging/aging-page').then(
            (m) => m.AgingPage,
          ),
      },
      {
        path: 'receivables/payables-aging',
        canMatch: [permissionGuard(PERM.purchaseInvoicesView)],
        data: {
          ...pageHead({
            crumbs: [
              RECEIVABLES_CRUMB,
              { labelKey: 'factory.aging.payablesTitle' },
            ],
            descriptionKey: 'factory.aging.payablesDescription',
          }),
          agingDirection: 'payables',
        },
        loadComponent: () =>
          import('./modules/receivables/aging/aging-page').then(
            (m) => m.AgingPage,
          ),
      },

      // ----- operating expenses -----------------------------------------------
      /*
       * Its own area rather than a corner of Receivables: the bills with no
       * material behind them are recorded by whoever opens the post, not by an
       * accounts clerk, and they clear through a DIFFERENT payable — an expense
       * in accounts payable would show in the AP balance and in no aging list.
       */
      {
        path: 'expenses/vouchers',
        canMatch: [permissionGuard(PERM.expensesView)],
        data: pageHead({
          crumbs: [
            EXPENSES_CRUMB,
            {
              labelKey: 'factory.expenses.title',
              link: ['/expenses/vouchers'],
            },
          ],
          descriptionKey: 'factory.expenses.description',
          deleted: {
            link: '/expenses/vouchers/deleted',
            perm: PERM.expensesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/expenses/expenses/expenses-page').then(
            (m) => m.ExpensesPage,
          ),
      },
      {
        path: 'expenses/vouchers/deleted',
        canMatch: [permissionGuard(PERM.expensesViewDeleted)],
        data: deletedRecords(
          {
            api: ExpensesDeletedApi,
            restorePerm: PERM.expensesRestore,
            restoredToastKey: 'factory.expenses.restored',
          },
          EXPENSES_CRUMB,
          { labelKey: 'factory.expenses.title', link: ['/expenses/vouchers'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'expenses/categories',
        canMatch: [permissionGuard(PERM.expenseCategoriesView)],
        data: pageHead({
          crumbs: [
            EXPENSES_CRUMB,
            {
              labelKey: 'factory.expenseCategories.title',
              link: ['/expenses/categories'],
            },
          ],
          descriptionKey: 'factory.expenseCategories.description',
          deleted: {
            link: '/expenses/categories/deleted',
            perm: PERM.expenseCategoriesViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/expenses/expense-categories/expense-categories-page'
          ).then((m) => m.ExpenseCategoriesPage),
      },
      {
        path: 'expenses/categories/deleted',
        canMatch: [permissionGuard(PERM.expenseCategoriesViewDeleted)],
        data: deletedRecords(
          {
            api: ExpenseCategoriesApi,
            restorePerm: PERM.expenseCategoriesRestore,
            restoredToastKey: 'factory.expenseCategories.restored',
          },
          EXPENSES_CRUMB,
          {
            labelKey: 'factory.expenseCategories.title',
            link: ['/expenses/categories'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'expenses/outstanding',
        canMatch: [permissionGuard(PERM.expensesView)],
        data: pageHead({
          crumbs: [
            EXPENSES_CRUMB,
            { labelKey: 'factory.expensesOutstanding.title' },
          ],
          descriptionKey: 'factory.expensesOutstanding.description',
        }),
        loadComponent: () =>
          import(
            './modules/expenses/outstanding/expenses-outstanding-page'
          ).then((m) => m.ExpensesOutstandingPage),
      },
      {
        path: 'expenses/summary',
        canMatch: [permissionGuard(PERM.expensesView)],
        data: pageHead({
          crumbs: [EXPENSES_CRUMB, { labelKey: 'factory.expenseSummary.title' }],
          descriptionKey: 'factory.expenseSummary.description',
        }),
        loadComponent: () =>
          import('./modules/expenses/summary/expense-summary-page').then(
            (m) => m.ExpenseSummaryPage,
          ),
      },

      // ----- treasury: where the money actually sits --------------------------
      /*
       * Its own area rather than a corner of Receivables or Accounting.
       *
       * Before it, every payment and receipt credited the same pooled account,
       * so the books could say how much money the factory had and not where any
       * of it was. Nothing here stores a balance: what a till holds is the sum
       * of the vouchers that touched it.
       */
      {
        path: 'treasury/transfers',
        canMatch: [permissionGuard(PERM.treasuryTransfersView)],
        data: pageHead({
          crumbs: [
            TREASURY_CRUMB,
            {
              labelKey: 'factory.treasuryTransfers.title',
              link: ['/treasury/transfers'],
            },
          ],
          descriptionKey: 'factory.treasuryTransfers.description',
          deleted: {
            link: '/treasury/transfers/deleted',
            perm: PERM.treasuryTransfersViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/treasury/transfers/treasury-transfers-page'
          ).then((m) => m.TreasuryTransfersPage),
      },
      {
        // Literal route ABOVE `:id`, or "deleted" is read as a transfer id and
        // the detail page requests a record that cannot exist.
        path: 'treasury/transfers/deleted',
        canMatch: [permissionGuard(PERM.treasuryTransfersViewDeleted)],
        data: deletedRecords(
          {
            api: TransfersDeletedApi,
            restorePerm: PERM.treasuryTransfersRestore,
            restoredToastKey: 'factory.treasuryTransfers.restored',
          },
          TREASURY_CRUMB,
          {
            labelKey: 'factory.treasuryTransfers.title',
            link: ['/treasury/transfers'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        /*
         * The document, whole. The list opens this; the toolbar opens a create
         * modal. Reading a transfer — what left against what arrived, whether
         * it reached the books, which document reversed which — is a different
         * job from keying one, and POST and REVERSE live here.
         */
        path: 'treasury/transfers/:id',
        canMatch: [permissionGuard(PERM.treasuryTransfersView)],
        data: pageHead({
          crumbs: [
            TREASURY_CRUMB,
            {
              labelKey: 'factory.treasuryTransfers.title',
              link: ['/treasury/transfers'],
            },
            { labelKey: 'factory.treasuryTransfers.view' },
          ],
          descriptionKey: 'factory.treasuryTransfers.viewDescription',
        }),
        loadComponent: () =>
          import(
            './modules/treasury/transfers/treasury-transfer-details-page'
          ).then((m) => m.TreasuryTransferDetailsPage),
      },
      {
        path: 'treasury/accounts',
        canMatch: [permissionGuard(PERM.treasuryAccountsView)],
        data: pageHead({
          crumbs: [
            TREASURY_CRUMB,
            {
              labelKey: 'factory.treasuryAccounts.title',
              link: ['/treasury/accounts'],
            },
          ],
          descriptionKey: 'factory.treasuryAccounts.description',
          deleted: {
            link: '/treasury/accounts/deleted',
            perm: PERM.treasuryAccountsViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/treasury/accounts/treasury-accounts-page'
          ).then((m) => m.TreasuryAccountsPage),
      },
      {
        path: 'treasury/accounts/deleted',
        canMatch: [permissionGuard(PERM.treasuryAccountsViewDeleted)],
        data: deletedRecords(
          {
            api: TreasuryAccountsApi,
            restorePerm: PERM.treasuryAccountsRestore,
            restoredToastKey: 'factory.treasuryAccounts.restored',
          },
          TREASURY_CRUMB,
          {
            labelKey: 'factory.treasuryAccounts.title',
            link: ['/treasury/accounts'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- who the factory is -----------------------------------------------
      /*
       * Its own area rather than under Accounting: the letterhead is not an
       * accounting setting, it is the identity every printed document carries —
       * and the person who fills it in is whoever set the factory up, not the
       * accountant who maps the chart.
       */
      {
        path: 'settings/company',
        canMatch: [permissionGuard(PERM.companyProfileUpdate)],
        data: pageHead({
          crumbs: [
            {
              labelKey: 'factory.companyProfile.title',
              link: ['/settings/company'],
            },
          ],
          descriptionKey: 'factory.companyProfile.description',
        }),
        loadComponent: () =>
          import('./modules/settings/company/company-profile-page').then(
            (m) => m.CompanyProfilePage,
          ),
      },

      // ----- tax codes --------------------------------------------------------
      /*
       * Under Accounting, because a rate only ever becomes real inside a
       * document that posts and the account it lands on is in the accounting
       * settings beside it.
       */
      {
        path: 'accounting/tax-codes',
        canMatch: [permissionGuard(PERM.taxCodesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            {
              labelKey: 'factory.taxCodes.title',
              link: ['/accounting/tax-codes'],
            },
          ],
          descriptionKey: 'factory.taxCodes.description',
          deleted: {
            link: '/accounting/tax-codes/deleted',
            perm: PERM.taxCodesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/tax-codes/tax-codes-page').then(
            (m) => m.TaxCodesPage,
          ),
      },
      {
        path: 'accounting/tax-codes/deleted',
        canMatch: [permissionGuard(PERM.taxCodesViewDeleted)],
        data: deletedRecords(
          {
            api: TaxCodesApi,
            restorePerm: PERM.taxCodesRestore,
            restoredToastKey: 'factory.taxCodes.restored',
          },
          ACCOUNTING_CRUMB,
          {
            labelKey: 'factory.taxCodes.title',
            link: ['/accounting/tax-codes'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- currencies and exchange rates ------------------------------------
      /*
       * Under Accounting rather than a Finance area of their own: a rate is only
       * ever consumed by the books, and the base currency IS the functional
       * currency of the journal.
       */
      {
        path: 'accounting/currencies',
        canMatch: [permissionGuard(PERM.currenciesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            {
              labelKey: 'factory.currencies.title',
              link: ['/accounting/currencies'],
            },
          ],
          descriptionKey: 'factory.currencies.description',
          deleted: {
            link: '/accounting/currencies/deleted',
            perm: PERM.currenciesViewDeleted,
          },
        }),
        loadComponent: () =>
          import('./modules/accounting/currencies/currencies-page').then(
            (m) => m.CurrenciesPage,
          ),
      },
      {
        path: 'accounting/currencies/deleted',
        canMatch: [permissionGuard(PERM.currenciesViewDeleted)],
        data: deletedRecords(
          {
            api: CurrenciesDeletedApi,
            restorePerm: PERM.currenciesRestore,
            restoredToastKey: 'factory.currencies.restored',
          },
          ACCOUNTING_CRUMB,
          {
            labelKey: 'factory.currencies.title',
            link: ['/accounting/currencies'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'accounting/exchange-rates',
        canMatch: [permissionGuard(PERM.exchangeRatesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            {
              labelKey: 'factory.exchangeRates.title',
              link: ['/accounting/exchange-rates'],
            },
          ],
          descriptionKey: 'factory.exchangeRates.description',
          deleted: {
            link: '/accounting/exchange-rates/deleted',
            perm: PERM.exchangeRatesViewDeleted,
          },
        }),
        loadComponent: () =>
          import(
            './modules/accounting/exchange-rates/exchange-rates-page'
          ).then((m) => m.ExchangeRatesPage),
      },
      {
        path: 'accounting/exchange-rates/deleted',
        canMatch: [permissionGuard(PERM.exchangeRatesViewDeleted)],
        data: deletedRecords(
          {
            api: ExchangeRatesDeletedApi,
            restorePerm: PERM.exchangeRatesRestore,
            restoredToastKey: 'factory.exchangeRates.restored',
          },
          ACCOUNTING_CRUMB,
          {
            labelKey: 'factory.exchangeRates.title',
            link: ['/accounting/exchange-rates'],
          },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- the four reports -------------------------------------------------
      /*
       * All four on `journalEntriesView`, because what they read IS the journal.
       * A report permission of its own would be a way to see the factory's
       * figures without holding the code that governs them.
       */
      {
        path: 'accounting/reports/trial-balance',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.accounting.trialBalance' },
          ],
          descriptionKey: 'factory.accounting.trialBalanceHint',
        }),
        loadComponent: () =>
          import('./modules/accounting/reports/trial-balance-page').then(
            (m) => m.TrialBalancePage,
          ),
      },
      {
        /*
         * Declared ABOVE `reports/ledger/:accountId`, so the literal segment is
         * never parsed as an account id. They are different paths today, but
         * the two are read as a pair and the order is the cheap insurance.
         */
        path: 'accounting/reports/general-ledger',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.accounting.generalLedger' },
          ],
          descriptionKey: 'factory.accounting.generalLedgerHint',
        }),
        loadComponent: () =>
          import('./modules/accounting/reports/general-ledger-page').then(
            (m) => m.GeneralLedgerPage,
          ),
      },
      {
        path: 'accounting/reports/income-statement',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.accounting.incomeStatement' },
          ],
          descriptionKey: 'factory.accounting.incomeStatementHint',
        }),
        loadComponent: () =>
          import('./modules/accounting/reports/income-statement-page').then(
            (m) => m.IncomeStatementPage,
          ),
      },
      {
        path: 'accounting/reports/balance-sheet',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            { labelKey: 'factory.accounting.balanceSheet' },
          ],
          descriptionKey: 'factory.accounting.balanceSheetHint',
        }),
        loadComponent: () =>
          import('./modules/accounting/reports/balance-sheet-page').then(
            (m) => m.BalanceSheetPage,
          ),
      },
      {
        // `:accountId` is in the URL so a statement can be linked and sent.
        path: 'accounting/reports/ledger/:accountId',
        canMatch: [permissionGuard(PERM.journalEntriesView)],
        data: pageHead({
          crumbs: [
            ACCOUNTING_CRUMB,
            {
              labelKey: 'factory.accounting.trialBalance',
              link: ['/accounting/reports/trial-balance'],
            },
            { labelKey: 'factory.accounting.ledger' },
          ],
          descriptionKey: 'factory.accounting.ledgerDescription',
        }),
        loadComponent: () =>
          import('./modules/accounting/reports/account-ledger-page').then(
            (m) => m.AccountLedgerPage,
          ),
      },

      // Where a failed permission guard lands.
      {
        path: 'icons',
        loadComponent: () => import('@space/ui').then((m) => m.IconViewer),
      },
      {
        path: 'forbidden',
        loadComponent: () => import('@space/ui').then((m) => m.NoPer),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
