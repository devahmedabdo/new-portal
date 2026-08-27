import { PERM } from '../../../../../../core/permissions/perm-keys';
import { SidebarSection } from '../interfaces/sidebar.interface';

/**
 * Lab navigation, grouped the way the work actually flows (API guide
 * section 11): reception and the bench first, then money, then the
 * catalogue that configures both, then administration.
 *
 * Every entry carries the permission that gates its screen, so a role
 * without `visits:view` simply never sees the visits link.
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
        icon: 'badge-check-solid',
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
        id: '/exports',
        name: { ar: 'ملفات التصدير', en: 'Exports' },
        link: '/exports',
        icon: 'xls',
      },
      {
        id: '/logs',
        name: { ar: 'سجل النشاط', en: 'Audit log' },
        link: '/logs',
        icon: 'logs',
        permission: PERM.auditLogsView,
      },
    ],
  },
];
