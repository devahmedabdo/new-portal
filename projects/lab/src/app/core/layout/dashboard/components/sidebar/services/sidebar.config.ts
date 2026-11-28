import { PERM } from '../../../../../../core/permissions/perm-keys';
import { ANALYTICS_REPORTS } from '../../../../../../modules/analytics/analytics-catalog';
import { MENUS, menuEntry, menuSectionEntries } from '../../../../../navigation/menus';
import { SidebarLink, SidebarSection } from '../interfaces/sidebar.interface';

/** Every report, as the screens the Reports entry stands for — each gated by everything it needs. */
const REPORT_LINKS: SidebarLink[] = ANALYTICS_REPORTS.map((report) => ({
  id: `/analytics/${report.key}`,
  name: report.name,
  link: `/analytics/${report.key}`,
  permission: report.permissions,
}));

/**
 * Lab navigation, short: the day's work — reception and the bench — one link
 * each, then one entry per MENU PAGE (reports, accounting, the catalogue),
 * whose page lists its screens as cards, and Settings' sections, each an entry
 * whose submenu lists its screens (the owner, 2026-11-24).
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
        // Booked by patients on the laboratory's page; cloud only, as the page is.
        id: '/home-visits',
        name: { ar: 'الزيارات المنزلية', en: 'Home visits' },
        link: '/home-visits',
        icon: 'home',
        permission: PERM.visitsView,
        deployment: 'cloud',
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
          {
            id: '/cultures',
            name: { ar: 'المزارع الجارية', en: 'Cultures in progress' },
            link: '/cultures',
            permission: PERM.resultsView,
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
    // What configures and governs the work, a menu page each: the sidebar
    // carries one entry per page instead of every screen on it
    // (`core/navigation/menus.ts`).
    id: 'sidebar.sections.manage',
    name: { ar: 'الإدارة', en: 'Management' },
    items: [
      {
        // Every report the user may open, on its own page; each needs
        // `analytics:view` AND what it reads, so a role sees only those.
        id: '/analytics',
        name: { ar: 'التقارير', en: 'Reports' },
        link: '/analytics',
        icon: 'pie-chart',
        permission: PERM.analyticsView,
        hub: REPORT_LINKS,
      },
      menuEntry(MENUS.accounting),
      menuEntry(MENUS.catalogue),
      // Settings is its sections, each an entry with a submenu of its screens:
      // «الإعدادات» (the lab, branches, users, roles), «الربط», «البيانات».
      ...menuSectionEntries(MENUS.settings),
      // The audit log (`/logs`, سجل النشاط) is off the menus for now, at the
      // owner's request; its page and route are unchanged. To bring it back,
      // add it to the Settings menu (`core/navigation/menus.ts`): { id: '/logs',
      // name: { ar: 'سجل النشاط', en: 'Audit log' }, link: '/logs', icon: 'logs', permission: PERM.auditLogsView, description }.
    ],
  },
];
