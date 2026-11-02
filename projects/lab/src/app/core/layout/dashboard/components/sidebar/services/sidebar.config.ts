import { PERM } from '../../../../../../core/permissions/perm-keys';
import { FEATURE } from '../../../../../../core/system/features.service';
import { ANALYTICS_REPORTS, ReportDefinition } from '../../../../../../modules/analytics/analytics-catalog';
import { SidebarLink, SidebarSection } from '../interfaces/sidebar.interface';

/** One link per report of a family, gated by everything the report needs. */
function reportLinks(family: ReportDefinition['family']): SidebarLink[] {
  return ANALYTICS_REPORTS.filter((report) => report.family === family).map((report) => ({
    id: `/analytics/${report.key}`,
    name: report.name,
    link: `/analytics/${report.key}`,
    permission: report.permissions,
  }));
}

/**
 * Lab navigation, grouped the way the work actually flows (API guide
 * section 11): reception and the bench first, then money, then the
 * catalogue that configures both, then administration.
 *
 * Every entry carries the permission that gates its screen, so a role
 * without `visits:view` simply never sees the visits link. An entry the PLAN
 * may not include also carries `feature` (`FEATURE.*`); both must pass.
 */
export const DEFAULT_SIDEBAR: SidebarSection[] = [
  {
    id: 'sidebar.sections.lab',
    name: { ar: 'المعمل', en: 'Laboratory' },
    items: [
      {
        id: '/',
        name: { ar: 'لوحة التحكم', en: 'Dashboard' },
        link: '/',
        icon: 'dashboard',
      },
      {
        id: '/patients',
        name: { ar: 'المرضى', en: 'Patients' },
        link: '/patients',
        icon: 'users',
        permission: PERM.patientsView,
      },
      {
        id: '/visits',
        name: { ar: 'الزيارات', en: 'Visits' },
        link: '/visits',
        icon: 'clock',
        permission: PERM.visitsView,
      },
      {
        // The doctors a visit names.
        id: '/doctors',
        name: { ar: 'الأطباء', en: 'Doctors' },
        link: '/doctors',
        icon: 'user-card',
        permission: PERM.doctorsView,
      },
      {
        id: '/results',
        name: { ar: 'النتائج', en: 'Results' },
        icon: 'edit-table',
        submenu: [
          {
            id: '/results/entry',
            name: { ar: 'إدخال النتائج', en: 'Result entry' },
            link: '/results/entry',
            permission: PERM.resultsCreate,
          },
          {
            id: '/results/verification',
            name: { ar: 'اعتماد النتائج', en: 'Verification queue' },
            link: '/results/verification',
            permission: PERM.resultsUpdate,
          },
        ],
      },
      {
        id: '/critical-alerts',
        name: { ar: 'التنبيهات الحرجة', en: 'Critical alerts' },
        link: '/critical-alerts',
        icon: 'circle-error',
        permission: PERM.criticalAlertsView,
      },
    ],
  },
  {
    // The reports, from their catalogue: each link needs everything its report
    // does, so a role sees only the reports it can open.
    id: 'sidebar.sections.reports',
    name: { ar: 'التقارير', en: 'Reports' },
    items: [
      {
        id: '/analytics',
        name: { ar: 'كل التقارير', en: 'All reports' },
        link: '/analytics',
        icon: 'pie-chart',
        permission: PERM.analyticsView,
      },
      {
        id: 'sidebar.analytics.money',
        name: { ar: 'التقارير المالية', en: 'Financial reports' },
        icon: 'chart-up',
        submenu: reportLinks('money'),
      },
      {
        id: 'sidebar.analytics.work',
        name: { ar: 'تقارير التشغيل', en: 'Operational reports' },
        icon: 'statics',
        submenu: reportLinks('work'),
      },
    ],
  },
  {
    id: 'sidebar.sections.accounting',
    name: { ar: 'الحسابات', en: 'Accounting' },
    items: [
      {
        id: '/invoices',
        name: { ar: 'الفواتير', en: 'Invoices' },
        link: '/invoices',
        icon: 'bills',
        permission: PERM.invoicesView,
      },
      {
        id: '/payments',
        name: { ar: 'المدفوعات', en: 'Payments' },
        link: '/payments',
        icon: 'money',
        permission: PERM.paymentsView,
      },
      {
        id: 'sidebar.insurance',
        name: { ar: 'التأمين', en: 'Insurance' },
        icon: 'badge-check',
        submenu: [
          {
            id: '/insurance/companies',
            name: { ar: 'شركات التأمين', en: 'Insurance companies' },
            link: '/insurance/companies',
            permission: PERM.insuranceView,
          },
          {
            id: '/insurance/claims',
            name: { ar: 'المطالبات', en: 'Claims' },
            link: '/insurance/claims',
            permission: PERM.insuranceView,
          },
        ],
      },
      {
        id: '/daily-closing',
        name: { ar: 'الإقفال اليومي', en: 'Daily closing' },
        link: '/daily-closing',
        icon: 'sales',
        permission: PERM.dailyClosingView,
      },
      {
        // The lab's tax settings and codes — off until the lab turns it on.
        id: '/taxes',
        name: { ar: 'الضرائب', en: 'Taxes' },
        link: '/taxes',
        icon: 'percent',
        permission: PERM.taxCodesView,
      },
      {
        // What the lab pays out; the closing sets it against the day's takings.
        id: 'sidebar.expenses',
        name: { ar: 'المصروفات', en: 'Expenses' },
        icon: 'money-out',
        submenu: [
          {
            id: '/expenses',
            name: { ar: 'المصروفات', en: 'Expenses' },
            link: '/expenses',
            permission: PERM.expensesView,
          },
          {
            id: '/expenses/summary',
            name: { ar: 'ملخص المصروفات', en: 'Expenses summary' },
            link: '/expenses/summary',
            permission: PERM.expensesView,
          },
          {
            id: '/expenses/categories',
            name: { ar: 'بنود المصروفات', en: 'Expense categories' },
            link: '/expenses/categories',
            permission: PERM.expensesView,
          },
        ],
      },
      {
        // Who the lab buys from — an expense names one, and its page shows
        // what was spent with it.
        id: '/suppliers',
        name: { ar: 'الموردون', en: 'Suppliers' },
        link: '/suppliers',
        icon: 'shipping-truck',
        permission: PERM.suppliersView,
      },
      {
        // What the lab owes its suppliers, and to whom — bills paid off by expenses.
        id: '/supplier-bills',
        name: { ar: 'فواتير الموردين', en: 'Supplier bills' },
        link: '/supplier-bills',
        icon: 'bills',
        permission: PERM.supplierBillsView,
      },
    ],
  },
  {
    id: 'sidebar.sections.catalog',
    name: { ar: 'الكتالوج', en: 'Catalogue' },
    items: [
      {
        id: '/test-categories',
        name: { ar: 'فئات التحاليل', en: 'Test categories' },
        link: '/test-categories',
        icon: 'layer',
        permission: PERM.testCategoriesView,
      },
      {
        id: '/test-definitions',
        name: { ar: 'التحاليل', en: 'Tests' },
        link: '/test-definitions',
        icon: 'cube',
        permission: PERM.testDefinitionsView,
      },
      {
        id: '/test-groups',
        name: { ar: 'مجموعات التحاليل', en: 'Test groups' },
        link: '/test-groups',
        icon: 'list-plus',
        permission: PERM.testGroupsView,
      },
      {
        // Right after Tests: an analysis picks its columns from here, and the
        // units and reference values are edited here, once, for all of them.
        id: '/lab-parameters',
        name: { ar: 'المؤشرات', en: 'Parameters' },
        link: '/lab-parameters',
        icon: 'flask',
        permission: PERM.labParametersView,
      },
      {
        id: '/price-lists',
        name: { ar: 'قوائم الأسعار', en: 'Price lists' },
        link: '/price-lists',
        icon: 'tax',
        permission: PERM.priceListsView,
      },
      {
        id: '/reference-profiles',
        name: { ar: 'بروفايلات المرجع', en: 'Reference profiles' },
        link: '/reference-profiles',
        icon: 'scale',
        permission: PERM.referenceProfilesView,
      },
      {
        id: '/report-templates',
        name: { ar: 'قوالب التقارير', en: 'Report templates' },
        link: '/report-templates',
        icon: 'file',
        permission: PERM.reportTemplatesView,
      },
      {
        // The header and footer every template prints, designed once.
        id: '/report-letterhead',
        name: { ar: 'ترويسة التقارير', en: 'Report letterhead' },
        link: '/report-letterhead',
        icon: 'file-text',
        permission: PERM.reportTemplatesView,
      },
    ],
  },
  {
    id: 'sidebar.sections.admin',
    name: { ar: 'الإدارة', en: 'Administration' },
    items: [
      {
        id: '/users',
        name: { ar: 'المستخدمون', en: 'Users' },
        link: '/users',
        icon: 'users',
        permission: PERM.usersView,
      },
      {
        id: '/roles',
        name: { ar: 'الأدوار', en: 'Roles' },
        link: '/roles',
        icon: 'lock-password',
        permission: PERM.rolesView,
      },
      {
        id: '/branches',
        name: { ar: 'الفروع', en: 'Branches' },
        link: '/branches',
        icon: 'store',
        permission: PERM.branchesView,
      },
      {
        id: '/lab-profile',
        name: { ar: 'بيانات المعمل', en: 'Lab profile' },
        link: '/lab-profile',
        icon: 'certificate',
        permission: PERM.labProfileView,
      },
      {
        // A new laboratory's history, restored from the system it used before.
        id: '/data-restore',
        name: { ar: 'استعادة البيانات', en: 'Restore old data' },
        link: '/data-restore',
        icon: 'history',
        permission: PERM.dataRestoreView,
      },
      {
        // An offline laboratory's licence: its state, the activation request, installing one.
        id: '/license',
        name: { ar: 'الترخيص', en: 'Licence' },
        link: '/license',
        icon: 'badge-check',
        permission: PERM.labProfileView,
        deployment: 'offline',
      },
      {
        // Moving the offline laboratory online: the wizard (its administrators only).
        id: '/move-online',
        name: { ar: 'الانتقال إلى الأونلاين', en: 'Move online' },
        link: '/move-online',
        icon: 'cloud-upload',
        permission: PERM.labProfileUpdate,
        deployment: 'offline',
      },
      {
        // This PC in the desktop app: its analyser connector, its laboratory
        // server, the PCs paired with it, what it is. Never in a browser.
        id: '/this-pc',
        name: { ar: 'هذا الجهاز', en: 'This PC' },
        link: '/this-pc',
        icon: 'pc',
        desktop: true,
      },
      {
        // The lab's own number: linking it, the wording, and every send.
        // Two gates: the PLAN must include WhatsApp, and the role must see it.
        id: 'sidebar.whatsapp',
        name: { ar: 'واتساب', en: 'WhatsApp' },
        icon: 'whatsapp',
        feature: FEATURE.whatsapp,
        submenu: [
          {
            id: '/whatsapp',
            // Linking the number, the wording and the switches — one page.
            name: { ar: 'الإعدادات', en: 'Settings' },
            link: '/whatsapp',
            permission: PERM.whatsappView,
          },
          {
            id: '/whatsapp/messages',
            name: { ar: 'سجل الرسائل', en: 'Message log' },
            link: '/whatsapp/messages',
            permission: PERM.whatsappView,
          },
        ],
      },
      {
        // Analysers sending results through the lab's connector.
        // Two gates: the PLAN must include it, and the role must see it.
        id: 'sidebar.instruments',
        name: { ar: 'أجهزة التحاليل', en: 'Analysers' },
        icon: 'cpu',
        feature: FEATURE.instruments,
        submenu: [
          {
            id: '/instruments',
            name: { ar: 'الأجهزة', en: 'Analysers' },
            link: '/instruments',
            permission: PERM.instrumentsView,
          },
          {
            id: '/instrument-connectors',
            name: { ar: 'برامج الربط', en: 'Connectors' },
            link: '/instrument-connectors',
            permission: PERM.instrumentsView,
          },
          {
            id: '/instrument-messages',
            name: { ar: 'رسائل الأجهزة', en: 'Messages' },
            link: '/instrument-messages',
            permission: PERM.instrumentMessagesView,
          },
        ],
      },
      {
        id: '/exports',
        name: { ar: 'ملفات التصدير', en: 'Exports' },
        link: '/exports',
        icon: 'xls',
      },
      // The audit log (`/logs`, سجل النشاط) is off the menu for now, at the
      // owner's request; its page and route are unchanged. To bring it back:
      // { id: '/logs', name: { ar: 'سجل النشاط', en: 'Audit log' }, link: '/logs', icon: 'logs', permission: PERM.auditLogsView },
    ],
  },
];
