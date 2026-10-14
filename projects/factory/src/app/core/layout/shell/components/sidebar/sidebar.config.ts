import { PERM } from '../../../../permissions/perm-keys';
import { SidebarSection } from './sidebar.interface';

/**
 * Factory navigation.
 *
 * Inventory is built first because purchasing, production and sales all book
 * against items and warehouses — building any of them first would need stubs of
 * it. The remaining sections arrive here in that same dependency order as their
 * modules ship.
 *
 * The two reference screens sit in a submenu under Items rather than beside it.
 * Items is where the day is spent; categories and units are set up once and
 * then rarely touched, and giving each its own rail slot made three entries
 * look equally important when they are not. The rail keeps the submenu usable
 * in both states — inline when pinned, a popup beside the icon when collapsed.
 *
 * Restore queues are deliberately NOT here. Every module has a `/deleted` list,
 * and putting each one in the nav would double the length of a menu that is
 * about to grow several more sections; each list page carries its own "Deleted"
 * toolbar button instead, gated on the same `view_deleted` code.
 *
 * Every entry carries the permission that gates its screen, so somebody without
 * `erp_items:view` never sees the items link. A parent disappears with its last
 * visible child. The guard only hides the route; the server re-checks every
 * call.
 */
export const FACTORY_SIDEBAR: SidebarSection[] = [
  {
    id: 'sidebar.sections.factory',
    name: { ar: 'المصنع', en: 'Factory' },
    items: [
      {
        id: '/',
        name: { ar: 'نظرة عامة', en: 'Overview' },
        link: '/',
        icon: 'dashboard',
      },
    ],
  },
  {
    id: 'sidebar.sections.inventory',
    name: { ar: 'المخازن', en: 'Inventory' },
    items: [
      {
        id: 'inventory-catalogue',
        name: { ar: 'الأصناف', en: 'Items' },
        icon: 'cube',
        submenu: [
          {
            id: '/inventory/items',
            name: { ar: 'كل الأصناف', en: 'All items' },
            link: '/inventory/items',
            permission: PERM.itemsView,
          },
          {
            id: '/inventory/categories',
            name: { ar: 'أقسام الأصناف', en: 'Item categories' },
            link: '/inventory/categories',
            permission: PERM.itemCategoriesView,
          },
          {
            id: '/inventory/units',
            name: { ar: 'وحدات القياس', en: 'Units of measure' },
            link: '/inventory/units',
            permission: PERM.unitsView,
          },
        ],
      },
      {
        id: '/inventory/warehouses',
        name: { ar: 'المخازن', en: 'Warehouses' },
        link: '/inventory/warehouses',
        icon: 'warehouse',
        permission: PERM.warehousesView,
      },
      {
        id: 'inventory-stock',
        name: { ar: 'حركة المخزون', en: 'Stock' },
        icon: 'arrow-transfer',
        submenu: [
          {
            // First, because it is the question most people arrive with.
            id: '/inventory/stock/on-hand',
            name: { ar: 'الرصيد الحالي', en: 'Stock on hand' },
            link: '/inventory/stock/on-hand',
            permission: PERM.stockMovementsView,
          },
          {
            id: '/inventory/stock-movements',
            name: { ar: 'حركات المخزون', en: 'Stock movements' },
            link: '/inventory/stock-movements',
            permission: PERM.stockMovementsView,
          },
          {
            id: '/inventory/stock-lots',
            name: { ar: 'اللوطات والرولات', en: 'Lots & reels' },
            link: '/inventory/stock-lots',
            permission: PERM.stockLotsView,
          },
        ],
      },
    ],
  },
  {
    id: 'sidebar.sections.purchasing',
    name: { ar: 'المشتريات', en: 'Purchasing' },
    items: [
      {

        // The gate log leads: it is the screen somebody is standing at a truck
        // with, and the one used every day.
        id: '/purchasing/goods-receipts',
        name: { ar: 'إذون الاستلام', en: 'Goods receipts' },
        link: '/purchasing/goods-receipts',
        icon: 'shipping-truck',
        permission: PERM.goodsReceiptsView,
      },
      {
        id: '/purchasing/purchase-orders',
        name: { ar: 'أوامر الشراء', en: 'Purchase orders' },
        link: '/purchasing/purchase-orders',
        icon: 'estimate',
        permission: PERM.purchaseOrdersView,
      },
       {
         id: '/receivables/purchase-invoices',
         name: { ar: 'فواتير المشتريات', en: 'Purchase invoices' },
         icon: 'shopping-cart-in',
            link: '/receivables/purchase-invoices',
            permission: PERM.purchaseInvoicesView,
          },
      {
        id: '/purchasing/partners',
        name: { ar: 'الموردين والعملاء', en: 'Partners' },
        link: '/purchasing/partners',
        icon: 'users',
        permission: PERM.partnersView,
      },
      {
        id: '/purchasing/supplier-quality',
        name: { ar: 'جودة الموردين', en: 'Supplier quality' },
        link: '/purchasing/supplier-quality',
        icon: 'pie-chart',
        permission: PERM.goodsReceiptsView,
      },
    ],
  },

  {
    // Operation, not setup — and above the setup section deliberately: a
    // supervisor opens a run every shift and a stage definition once a year.
    id: 'sidebar.sections.production',
    name: { ar: 'الإنتاج', en: 'Production' },
    items: [
      {
        // The daily screen leads.
        id: '/production/production-runs',
        name: { ar: 'تشغيلات الإنتاج', en: 'Production runs' },
        link: '/production/production-runs',
        icon: 'play',
        permission: PERM.productionRunsView,
      },
      {
        id: '/production/production-orders',
        name: { ar: 'أوامر الإنتاج', en: 'Production orders' },
        link: '/production/production-orders',
        icon: 'estimate',
        permission: PERM.productionOrdersView,
      },
    ],
  },

  {
    // Beside production rather than under Settings: the laboratory is a daily
    // operation, and its decision is what lets a reel leave the mill.
    id: 'sidebar.sections.quality',
    name: { ar: 'الجودة', en: 'Quality' },
    items: [
      {
        id: '/quality/inspections',
        name: { ar: 'فحوصات الجودة', en: 'Inspections' },
        link: '/quality/inspections',
        icon: 'flask',
        permission: PERM.qualityInspectionsView,
      },
      {
        id: '/quality/settings',
        name: { ar: 'إعدادات الجودة', en: 'Quality settings' },
        link: '/quality/settings',
        icon: 'settings',
        permission: PERM.qualitySettingsView,
      },
    ],
  },

  {
    // Between the laboratory and the setup section, because that is the order
    // the material moves in: a jumbo is inspected, then slit, then shipped.
    id: 'sidebar.sections.slitting',
    name: { ar: 'التقطيع', en: 'Slitting' },
    items: [
      {
        // The daily screen leads, as it does under Production.
        id: '/slitting/cutting-orders',
        name: { ar: 'أوامر التقطيع', en: 'Cutting orders' },
        link: '/slitting/cutting-orders',
        icon: 'slitting',
        permission: PERM.cuttingOrdersView,
      },
      {
        id: '/slitting/cutting-patterns',
        name: { ar: 'أنماط التقطيع', en: 'Cutting patterns' },
        link: '/slitting/cutting-patterns',
        icon: 'ruler',
        permission: PERM.cuttingPatternsView,
      },
    ],
  },

  {
    // After slitting, because that is the order the material moves in: a jumbo
    // is inspected, slit, then sold. The daily screens lead; the customer
    // specification is written once a year and sits last.
    id: 'sidebar.sections.sales',
    name: { ar: 'المبيعات', en: 'Sales' },
    items: [
      {
        id: '/sales/orders',
        name: { ar: 'أوامر البيع', en: 'Sales orders' },
        link: '/sales/orders',
        icon: 'estimate',
        permission: PERM.salesOrdersView,
      },
      {
        id: '/sales/delivery-notes',
        name: { ar: 'إذون التسليم', en: 'Delivery notes' },
        link: '/sales/delivery-notes',
        icon: 'shipping-truck',
        permission: PERM.deliveryNotesView,
      },
      {
        id: '/sales/returns',
        name: { ar: 'مرتجعات البيع', en: 'Sales returns' },
        link: '/sales/returns',
        icon: 'undo',
        permission: PERM.salesReturnsView,
      },
      {
        id: '/sales/product-specs',
        name: { ar: 'مواصفات العملاء', en: 'Product specifications' },
        link: '/sales/product-specs',
        icon: 'ruler',
        permission: PERM.productSpecsView,
      },
    ],
  },

  {
    // After sales, because costing reads what every earlier section wrote: the
    // ledger, the runs, the catalogue. It is the last thing that happens to a
    // batch and the last section in the list.
    id: 'sidebar.sections.costing',
    name: { ar: 'التكاليف', en: 'Costing' },
    items: [
      {
        id: '/costing/cost-sheets',
        name: { ar: 'أوراق التكلفة', en: 'Cost sheets' },
        link: '/costing/cost-sheets',
        icon: 'estimate',
        permission: PERM.costSheetsView,
      },
      {
        id: '/costing/reports',
        name: { ar: 'تقارير التكاليف', en: 'Cost reports' },
        link: '/costing/reports',
        icon: 'pie-chart',
        permission: PERM.costSheetsView,
      },
    ],
  },

  {
    // Immediately after costing and before maintenance: the dashboards read
    // every section above them and nothing reads the dashboards, so they sit at
    // the end of the operational run rather than at the top as a landing page.
    // The OVERVIEW is the landing page; this is where somebody goes to ask a
    // question rather than to see how today is going.
    id: 'sidebar.sections.dashboards',
    name: { ar: 'لوحات المعلومات', en: 'Dashboards' },
    items: [
      {
        id: '/dashboards',
        name: { ar: 'لوحات المصنع', en: 'Factory dashboards' },
        link: '/dashboards',
        icon: 'pie-chart',
        permission: PERM.productionRunsView,
      },
    ],
  },


  {
    // Setup, not operation: this section configures HOW the factory makes
    // things. The production orders and runs above are the daily screens — a
    // storekeeper opens a run every shift and a stage definition once a year,
    // and putting them together would bury the daily screen under the annual.
    id: 'sidebar.sections.manufacturing',
    name: { ar: 'التصنيع', en: 'Manufacturing' },
    items: [
      {
        // The process leads: it is the thing that makes the rest configurable,
        // and the screen somebody opens to answer "what do we actually do".
        id: '/manufacturing/production-stages',
        name: { ar: 'مراحل الإنتاج', en: 'Production stages' },
        link: '/manufacturing/production-stages',
        icon: 'workflow',
        permission: PERM.productionStagesView,
      },
      {
        id: '/manufacturing/recipes',
        name: { ar: 'الوصفات (التركيبات)', en: 'Recipes' },
        link: '/manufacturing/recipes',
        icon: 'file-text',
        permission: PERM.recipesView,
      },
      {
        id: '/manufacturing/production-lines',
        name: { ar: 'خطوط الإنتاج', en: 'Production lines' },
        link: '/manufacturing/production-lines',
        icon: 'factory',
        permission: PERM.productionLinesView,
      },
      {
        id: '/manufacturing/machines',
        name: { ar: 'المكائن', en: 'Machines' },
        link: '/manufacturing/machines',
        icon: 'settings',
        permission: PERM.machinesView,
      },
      {
        id: '/manufacturing/quality-parameters',
        name: { ar: 'معايير الجودة', en: 'Quality parameters' },
        link: '/manufacturing/quality-parameters',
        icon: 'check-mark',
        permission: PERM.qualityParametersView,
      },
      {
        id: '/manufacturing/waste-types',
        name: { ar: 'أنواع الهالك', en: 'Waste types' },
        link: '/manufacturing/waste-types',
        icon: 'delete',
        permission: PERM.wasteTypesView,
      },
      {
        id: '/manufacturing/cost-components',
        name: { ar: 'عناصر التكلفة', en: 'Cost components' },
        link: '/manufacturing/cost-components',
        icon: 'pie-chart',
        permission: PERM.costComponentsView,
      },
    ],
  },

  {
    id: 'sidebar.sections.accounting',
    name: { ar: 'الحسابات', en: 'Accounting' },
    items: [
      {
        // One call, one picture — and the only screen that catches the two
        // states that block the whole area: no fiscal year, and books that do
        // not balance.
        id: '/accounting',
        name: { ar: 'نظرة عامة', en: 'Overview' },
        link: '/accounting',
        icon: 'dashboard',
        permission: PERM.journalEntriesView,
      },
      {
        id: '/accounting/journal-entries',
        name: { ar: 'القيود اليومية', en: 'Journal entries' },
        link: '/accounting/journal-entries',
        icon: 'file',
        permission: PERM.journalEntriesView,
      },
      {
        id: '/accounting/accounts',
        name: { ar: 'شجرة الحسابات', en: 'Chart of accounts' },
        link: '/accounting/accounts',
        permission: PERM.accountsView,
      },
      {
        /*
         * The chart and the calendar are set up once and then rarely touched,
         * so they sit in a submenu rather than taking two rail slots beside the
         * journal — the same call the inventory reference screens made.
         */
        id: 'accounting-setup',
        name: { ar: 'الإعداد', en: 'Setup' },
        icon: 'settings',
        submenu: [
          {
            id: '/accounting/fiscal-years',
            name: { ar: 'السنوات المالية', en: 'Fiscal years' },
            link: '/accounting/fiscal-years',
            permission: PERM.fiscalYearsView,
          },
          {
            /*
             * Under Accounting rather than beside the invoices: a rate is a
             * policy an accountant states, and whoever raises the invoice only
             * ever picks from it.
             */
            id: '/accounting/tax-codes',
            name: { ar: 'أكواد الضريبة', en: 'Tax codes' },
            link: '/accounting/tax-codes',
            permission: PERM.taxCodesView,
          },
          {
            id: '/accounting/currencies',
            name: { ar: 'العملات', en: 'Currencies' },
            link: '/accounting/currencies',
            permission: PERM.currenciesView,
          },
          {
            id: '/accounting/exchange-rates',
            name: { ar: 'أسعار الصرف', en: 'Exchange rates' },
            link: '/accounting/exchange-rates',
            permission: PERM.exchangeRatesView,
          },
          {
            id: '/accounting/settings',
            name: { ar: 'إعدادات الحسابات', en: 'Accounting settings' },
            link: '/accounting/settings',
            permission: PERM.accountingSettingsView,
          },
        ],
      },
      {
        /*
         * Its own group rather than a corner of Accounting: an accounts clerk
         * lives here all day and never opens the chart of accounts.
         */
        id: 'receivables',
        name: { ar: 'الذمم', en: 'Receivables & payables' },
        icon: 'bank',
        submenu: [
          {
            id: '/receivables/sales-invoices',
            name: { ar: 'فواتير المبيعات', en: 'Sales invoices' },
            link: '/receivables/sales-invoices',
            permission: PERM.salesInvoicesView,
          },

          {
            id: '/receivables/payments',
            name: { ar: 'المدفوعات والتحصيلات', en: 'Payments & receipts' },
            link: '/receivables/payments',
            permission: PERM.paymentsView,
          },

        ],
      },
      {
        /*
         * Its own group rather than a corner of Receivables: the bills with no
         * material behind them are recorded by whoever opens the post, and they
         * clear through a different payable — so the two "what we owe" lists
         * must not read as one.
         */
        id: 'expenses',
        name: { ar: 'المصروفات', en: 'Expenses' },
        icon: 'money',
        submenu: [
          {
            id: '/expenses/vouchers',
            name: { ar: 'سندات المصروفات', en: 'Expense vouchers' },
            link: '/expenses/vouchers',
            permission: PERM.expensesView,
          },
          {
            id: '/expenses/outstanding',
            name: { ar: 'مصروفات غير مسددة', en: 'Unpaid expenses' },
            link: '/expenses/outstanding',
            permission: PERM.expensesView,
          },
          {
            id: '/expenses/summary',
            name: { ar: 'تحليل المصروفات', en: 'Expense analysis' },
            link: '/expenses/summary',
            permission: PERM.expensesView,
          },
          {
            id: '/expenses/categories',
            name: { ar: 'بنود المصروفات', en: 'Expense categories' },
            link: '/expenses/categories',
            permission: PERM.expenseCategoriesView,
          },
        ],
      },
      {
        /*
         * Its own group, beside Expenses rather than inside Accounting: a till
         * is maintained by an accountant but a transfer is keyed by whoever
         * walks the money, and folding them into the books' menu would put the
         * daily act behind a heading that person never opens.
         */
        id: 'treasury',
        name: { ar: 'الخزينة والبنوك', en: 'Treasury' },
        icon: 'bank',
        submenu: [
          {
            id: '/treasury/transfers',
            name: { ar: 'سندات التحويل', en: 'Transfers' },
            link: '/treasury/transfers',
            permission: PERM.treasuryTransfersView,
          },
          {
            id: '/treasury/accounts',
            name: { ar: 'الخزن والحسابات البنكية', en: 'Cashboxes & banks' },
            link: '/treasury/accounts',
            permission: PERM.treasuryAccountsView,
          },
        ],
      },
      {
        /*
         * Four reports, one submenu, all on `journalEntriesView` — what they
         * read IS the journal. They group rather than taking four rail slots
         * for what is really one question: what do the books say.
         */
        id: 'accounting-reports',
        name: { ar: 'التقارير المالية', en: 'Financial reports' },
        icon: 'pie-chart',
        submenu: [
          {
            id: '/accounting/reports/trial-balance',
            name: { ar: 'ميزان المراجعة', en: 'Trial balance' },
            link: '/accounting/reports/trial-balance',
            permission: PERM.journalEntriesView,
          },
          {
            id: '/accounting/reports/income-statement',
            name: { ar: 'قائمة الدخل', en: 'Income statement' },
            link: '/accounting/reports/income-statement',
            permission: PERM.journalEntriesView,
          },
          {
            id: '/accounting/reports/balance-sheet',
            name: { ar: 'الميزانية العمومية', en: 'Balance sheet' },
            link: '/accounting/reports/balance-sheet',
            permission: PERM.journalEntriesView,
          },
            {
            id: '/receivables/receivables-aging',
            name: { ar: 'أعمار العملاء', en: 'Receivables aging' },
            link: '/receivables/receivables-aging',
            permission: PERM.salesInvoicesView,
          },
          {
            id: '/receivables/payables-aging',
            name: { ar: 'أعمار الموردين', en: 'Payables aging' },
            link: '/receivables/payables-aging',
            permission: PERM.purchaseInvoicesView,
          },
        ],
      },
    ],
  },
  {
    id: 'sidebar.sections.settings',
    name: { ar: 'الإعدادات', en: 'Settings' },
    items: [
      {
        /*
         * First in the section, because it is the first thing a new
         * installation needs: until it is filled in, every document the factory
         * prints carries no seller name and no tax registration number — which
         * makes a printed invoice not a tax invoice at all.
         *
         * Gated on UPDATE and not VIEW, because there is no view code: reading
         * the profile is ungated on the server so that a letterhead appears
         * whatever role the person printing holds. The SCREEN is only worth
         * opening to somebody who may change it.
         */
        id: '/settings/company',
        name: { ar: 'بيانات الشركة', en: 'Company profile' },
        link: '/settings/company',
        icon: 'factory',
        permission: PERM.companyProfileUpdate,
      },
      {
        id: '/users',
        name: { ar: 'المستخدمين', en: 'Users' },
        link: '/users',
        icon: 'users',
        permission: PERM.usersView,
      },
      {
        /*
         * Its own permission, not bundled with users or roles: the trail is what
         * an investigator reads, and whoever can manage staff should not see who
         * changed whose salary purely as a side effect.
         */
        id: '/audit-logs',
        name: { ar: 'سجل التغييرات', en: 'Audit trail' },
        link: '/audit-logs',
        icon: 'file',
        permission: PERM.auditLogsView,
      },
      {
        id: '/roles',
        name: { ar: 'الأدوار والصلاحيات', en: 'Roles & permissions' },
        link: '/roles',
        icon: 'lock-password',
        permission: PERM.rolesView,
      },
    ],
  },
  {
    /*
     * Devices and the weighbridge, immediately before maintenance.
     *
     * The WEIGHBRIDGE leads, not the device register. It is somebody's whole
     * shift — a truck arrives, is weighed, comes back, is weighed again — while
     * the register is what an engineer opens when a scale stops answering. The
     * section is ordered by who opens it how often, which is why the profile
     * catalogue is last: it is edited when a new indicator model arrives, which
     * is once a year.
     */
    id: 'sidebar.sections.devices',
    name: { ar: 'الأجهزة والميزان', en: 'Devices & weighbridge' },
    items: [
      {
        id: '/weighbridge',
        name: { ar: 'الميزان', en: 'Weighbridge' },
        link: '/weighbridge',
        icon: 'shipping-truck',
        permission: PERM.weighingTicketsView,
      },
      {
        id: '/weighbridge/tickets',
        name: { ar: 'تذاكر الوزن', en: 'Weighing tickets' },
        link: '/weighbridge/tickets',
        icon: 'file',
        permission: PERM.weighingTicketsView,
      },
      {
        id: '/devices',
        name: { ar: 'الأجهزة', en: 'Devices' },
        link: '/devices',
        icon: 'settings',
        permission: PERM.devicesView,
      },
      {
        id: '/devices/profiles',
        name: { ar: 'ملفات الأجهزة', en: 'Device profiles' },
        link: '/devices/profiles',
        icon: 'cpu',
        permission: PERM.deviceProfilesView,
      },
    ],
  },

  {
    // Between costing and manufacturing setup, because maintenance is the same
    // shape as costing: a daily screen (the stoppage register), and reports read
    // from what everything else already recorded.
    //
    // The stoppage register leads, not the reason catalogue: an operator opens
    // this section to say a machine has stopped, and the catalogue is something
    // somebody edits once a quarter.
    id: 'sidebar.sections.maintenance',
    name: { ar: 'الصيانة والتوقفات', en: 'Maintenance & downtime' },
    items: [
      {
        id: '/maintenance/downtime-events',
        name: { ar: 'التوقفات', en: 'Downtime' },
        link: '/maintenance/downtime-events',
        icon: 'pause',
        permission: PERM.downtimeEventsView,
      },
      {
        id: '/maintenance/maintenance-orders',
        name: { ar: 'أوامر الصيانة', en: 'Work orders' },
        link: '/maintenance/maintenance-orders',
        icon: 'settings',
        permission: PERM.maintenanceOrdersView,
      },
      {
        id: '/maintenance/reports',
        name: { ar: 'تقارير الصيانة', en: 'Maintenance reports' },
        link: '/maintenance/reports',
        icon: 'pie-chart',
        permission: PERM.downtimeEventsView,
      },
      {
        // Last: a catalogue nobody opens daily.
        id: '/maintenance/downtime-reasons',
        name: { ar: 'أسباب التوقف', en: 'Downtime reasons' },
        link: '/maintenance/downtime-reasons',
        icon: 'list',
        permission: PERM.downtimeReasonsView,
      },
    ],
  },

  {
    id: 'sidebar.sections.hr',
    name: { ar: 'الموارد البشرية', en: 'Human resources' },
    items: [
      {
        id: '/hr/employees',
        name: { ar: 'الموظفين', en: 'Employees' },
        link: '/hr/employees',
        icon: 'users',
        permission: PERM.employeesView,
      },
      {
        // Its own slot rather than a place in the Organisation submenu: the org
        // chart is set up once, while working patterns are revisited whenever
        // the mill changes how it runs — and every attendance score is measured
        // against them.
        id: '/hr/shifts',
        name: { ar: 'الورديات', en: 'Shifts' },
        link: '/hr/shifts',
        icon: 'clock',
        permission: PERM.shiftsView,
      },
      {
        // Two entries rather than one: reading and correcting single days is a
        // different job from entering a shift's worth of them, and the clerk
        // who does the second rarely wants to start from the first.
        id: 'hr-attendance',
        name: { ar: 'الحضور والانصراف', en: 'Attendance' },
        icon: 'clock-alert',
        submenu: [
          {
            id: '/hr/attendance',
            name: { ar: 'سجل الحضور', en: 'Attendance log' },
            link: '/hr/attendance',
            permission: PERM.attendanceView,
          },
          {
            id: '/hr/attendance/day-sheet',
            name: { ar: 'كشف اليوم', en: 'Day sheet' },
            link: '/hr/attendance/day-sheet',
            permission: PERM.attendanceCreate,
          },
          {
            id: '/hr/attendance/import',
            name: { ar: 'استيراد البصمات', en: 'Import punches' },
            link: '/hr/attendance/import',
            permission: PERM.attendanceCreate,
          },
          {
            // The terminals that feed the log, alongside what they feed.
            id: '/hr/devices',
            name: { ar: 'أجهزة البصمة', en: 'Capture devices' },
            link: '/hr/devices',
            permission: PERM.attendanceDevicesView,
          },
          {
            // The attendance half of a payroll run.
            id: '/hr/attendance/summary',
            name: { ar: 'ملخص الحضور', en: 'Attendance summary' },
            link: '/hr/attendance/summary',
            permission: PERM.attendanceView,
          },
        ],
      },
      {
        // The timeline of who worked what, and when. Its own permission and its
        // own slot: defining a pattern is configuration, staffing it is a
        // decision, and factories rarely give both to the same people.
        id: '/hr/shift-assignments',
        name: { ar: 'إسناد الورديات', en: 'Shift assignments' },
        link: '/hr/shift-assignments',
        icon: 'calendar',
        permission: PERM.shiftAssignmentsView,
      },
      {
        id: 'hr-overtime',
        name: { ar: 'الوقت الإضافي', en: 'Overtime' },
        icon: 'clock',
        submenu: [
          {
            id: '/hr/overtime',
            name: { ar: 'مطالبات الوقت الإضافي', en: 'Overtime claims' },
            link: '/hr/overtime',
            permission: PERM.overtimeView,
          },
          {
            id: '/hr/overtime/pending',
            name: { ar: 'مطالبات في انتظار القرار', en: 'Approval queue' },
            link: '/hr/overtime/pending',
            permission: PERM.overtimeView,
          },
        ],
      },
      {
        // Requests are the daily screen; types and balances are the setup behind
        // them, so all three sit together rather than taking three rail slots.
        id: 'hr-leave',
        name: { ar: 'الإجازات', en: 'Leave' },
        icon: 'calendar',
        submenu: [
          {
            id: '/hr/leave-requests',
            name: { ar: 'طلبات الإجازات', en: 'Leave requests' },
            link: '/hr/leave-requests',
            permission: PERM.leaveRequestsView,
          },
          {
            id: '/hr/leave-requests/pending',
            name: { ar: 'طلبات في انتظار القرار', en: 'Approval queue' },
            link: '/hr/leave-requests/pending',
            permission: PERM.leaveRequestsView,
          },
          {
            id: '/hr/leave-balances',
            name: { ar: 'أرصدة الإجازات', en: 'Leave balances' },
            link: '/hr/leave-balances',
            permission: PERM.leaveBalancesView,
          },
          {
            id: '/hr/leave-types',
            name: { ar: 'أنواع الإجازات', en: 'Leave types' },
            link: '/hr/leave-types',
            permission: PERM.leaveTypesView,
          },
        ],
      },
      {
        // The run is the screen; inputs, advances and standing deductions are
        // what it reads, so they sit behind it rather than beside it.
        id: 'hr-payroll',
        name: { ar: 'الرواتب', en: 'Payroll' },
        icon: 'money-out',
        submenu: [
          {
            id: '/hr/payroll',
            name: { ar: 'دورات الرواتب', en: 'Payroll runs' },
            link: '/hr/payroll',
            permission: PERM.payrollPeriodsView,
          },
          {
            id: '/hr/payroll-inputs',
            name: { ar: 'مدخلات الرواتب', en: 'Payroll inputs' },
            link: '/hr/payroll-inputs',
            permission: PERM.payrollInputsView,
          },
          {
            id: '/hr/payroll-inputs/summary',
            name: { ar: 'ملخص المدخلات', en: 'Inputs summary' },
            link: '/hr/payroll-inputs/summary',
            permission: PERM.payrollInputsView,
          },
          {
            id: '/hr/advances',
            name: { ar: 'السلف', en: 'Salary advances' },
            link: '/hr/advances',
            permission: PERM.advancesView,
          },
          {
            id: '/hr/deductions',
            name: { ar: 'الاستقطاعات', en: 'Deductions' },
            link: '/hr/deductions',
            permission: PERM.deductionsView,
          },
        ],
      },
      {
        id: 'hr-documents',
        name: { ar: 'المستندات', en: 'Documents' },
        icon: 'file',
        submenu: [
          {
            id: '/hr/documents',
            name: { ar: 'كل المستندات', en: 'All documents' },
            link: '/hr/documents',
            permission: PERM.employeeDocumentsView,
          },
          {
            // The list HR actually works from.
            id: '/hr/documents/expiring',
            name: { ar: 'مستندات تنتهي قريبًا', en: 'Needing renewal' },
            link: '/hr/documents/expiring',
            permission: PERM.employeeDocumentsView,
          },
        ],
      },
      {
        // The overview is one call and one picture; each report under it is its
        // own screen, because each is guarded on a different code and carries
        // its own filters. They group rather than taking five rail slots for
        // what is really one question — how is HR doing.
        id: 'hr-reports',
        name: { ar: 'تقارير الموارد البشرية', en: 'HR reports' },
        icon: 'pie-chart',
        submenu: [
          {
            id: '/hr/reports',
            name: { ar: 'نظرة عامة', en: 'Overview' },
            link: '/hr/reports',
            permission: PERM.employeesView,
          },
          {
            id: '/hr/reports/headcount',
            name: { ar: 'أعداد الموظفين', en: 'Headcount' },
            link: '/hr/reports/headcount',
            permission: PERM.employeesView,
          },
          {
            id: '/hr/reports/leave-liability',
            name: { ar: 'التزام الإجازات', en: 'Leave liability' },
            link: '/hr/reports/leave-liability',
            permission: PERM.leaveBalancesView,
          },
          {
            id: '/hr/reports/payroll',
            name: { ar: 'الرواتب حسب القسم', en: 'Payroll by department' },
            link: '/hr/reports/payroll',
            permission: PERM.employeePayrollsView,
          },
          {
            // Its own screen since before the split — linked, not duplicated.
            id: '/hr/documents/expiring',
            name: { ar: 'المستندات المنتهية', en: 'Expiring documents' },
            link: '/hr/documents/expiring',
            permission: PERM.employeeDocumentsView,
          },
        ],
      },
      {
        // The org chart is exactly two levels plus the job catalogue, and all
        // three are set up once and then rarely touched — so they sit behind
        // one entry rather than taking three slots beside Employees.
        id: 'hr-organization',
        name: { ar: 'الهيكل التنظيمي', en: 'Organisation' },
        icon: 'network',
        submenu: [
          {
            id: '/hr/departments',
            name: { ar: 'الأقسام', en: 'Departments' },
            link: '/hr/departments',
            permission: PERM.departmentsView,
          },
          {
            id: '/hr/sections',
            name: { ar: 'الأقسام الفرعية', en: 'Sections' },
            link: '/hr/sections',
            permission: PERM.sectionsView,
          },
          {
            id: '/hr/positions',
            name: { ar: 'الوظائف', en: 'Positions' },
            link: '/hr/positions',
            permission: PERM.positionsView,
          },
        ],
      },
    ],
  },
];
