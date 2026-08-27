import { PERM } from '../../../../permissions/perm-keys';
import { SidebarSection } from './sidebar.interface';

/**
 * HelpDesk navigation.
 *
 * The legacy app carried this as a hardcoded array inside
 * `header.component.ts#getPermissions()`, rebuilt on every construction. It is
 * declarative here, and each entry names the permission that gates its screen,
 * so a user without `salesView` never sees the sales link. The guard only
 * hides the route; the server re-checks every call.
 *
 * Nothing nests. Every entry is a screen, and a "Settings" parent holding nine
 * of them cost a click and any sense of where you were. They are grouped by
 * what they are *for* instead, which is the grouping an operator already has
 * in their head:
 *
 *  - work        what a portal user does about a specific customer today
 *  - sales       raising a subscription, and everything a request draws on
 *  - apps        software on a customer's device — theirs and ours
 *  - customers   what we publish into a customer's dashboard
 *  - admin       who may use this portal, and how tickets are routed
 *
 * A section disappears whole when a user holds none of the codes in it, which
 * is what `setting.component.ts` checked by hand.
 */
export const PORTAL_SIDEBAR: SidebarSection[] = [
  {
    id: 'sidebar.sections.work',
    name: { ar: 'العمل اليومي', en: 'Work' },
    items: [
      {
        id: 'home',
        name: { ar: 'الرئيسية', en: 'Home' },
        link: '/',
        icon: 'dashboard',
      },
      {
        // Raised by a portal user to report a customer's problem.
        id: 'tickets',
        name: { ar: 'التذاكر', en: 'Tickets' },
        link: '/tickets',
        icon: 'coupon',
      },
      {
        id: 'customer-success',
        name: { ar: 'نجاح العملاء', en: 'Customer success' },
        link: '/customer-success',
        icon: 'users',
        permission: PERM.customerSuccessView,
      },
      // The knowledge base (`/kb`) belongs here. It is left out until the
      // screen exists — see `PLANNED_ROUTES` in `app.routes.ts`.
    ],
  },
  {
    /*
     * Everything a signup request touches.
     *
     * A request picks a plan, is filed under an activity, and is checked
     * against the banned names — so the three sit beside it rather than under
     * a settings drawer nobody opens while selling.
     */
    id: 'sidebar.sections.sales',
    name: { ar: 'المبيعات', en: 'Sales' },
    items: [
      {
        id: 'sales',
        name: { ar: 'طلبات الاشتراك', en: 'Requests' },
        link: '/sales',
        icon: 'chart-up',
        permission: PERM.salesView,
      },
      {
        id: 'settings-plans',
        name: { ar: 'الباقات', en: 'Plans' },
        link: '/settings/plans',
        icon: 'money-saving-jar',
        permission: PERM.packagesManage,
      },
      {
        id: 'settings-activities',
        name: { ar: 'الأنشطة', en: 'Activities' },
        link: '/settings/activities',
        icon: 'store',
        permission: PERM.activitiesManage,
      },
      {
        id: 'settings-banned-names',
        name: { ar: 'الاسماء المحظورة', en: 'Banned names' },
        link: '/settings/banned-names',
        icon: 'circle-minus',
        permission: PERM.bannedNamesManage,
      },
    ],
  },
  {
    /*
     * Software running on a customer's device: third-party apps that integrate
     * with their dashboard, and the release we push our own apps to.
     */
    id: 'sidebar.sections.apps',
    name: { ar: 'التطبيقات', en: 'Apps' },
    items: [
      {
        id: 'settings-marketplace',
        name: { ar: 'متجر التطبيقات', en: 'Marketplace' },
        link: '/settings/marketplace',
        icon: 'cube',
        permission: PERM.marketplaceView,
      },
      {
        id: 'settings-versions',
        name: { ar: 'الاصدارات', en: 'Versions' },
        link: '/settings/versions',
        icon: 'cloud-upload',
        permission: PERM.versionsManage,
      },
    ],
  },
  {
    /*
     * What we publish into a customer's dashboard. Email templates
     * (`PERM.emailsManage`) belong here as well, and are left out until that
     * screen exists: with no route to match, the link falls through the
     * wildcard and lands the user somewhere else. See `SETTINGS_TODO` in
     * `settings.routes.ts`.
     */
    id: 'sidebar.sections.customers',
    name: { ar: 'ما يصل للعملاء', en: 'Customer notices' },
    items: [
      {
        id: 'settings-alerts',
        name: { ar: 'التنبيهات', en: 'Alerts' },
        link: '/settings/alerts',
        icon: 'bell',
        permission: PERM.alertsManage,
      },
    ],
  },
  {
    /*
     * The portal itself: who may sign in, what they may do, and the sections a
     * ticket is filed under.
     */
    id: 'sidebar.sections.admin',
    name: { ar: 'الإدارة', en: 'Administration' },
    items: [
      {
        id: 'settings-users',
        name: { ar: 'المستخدمين', en: 'Users' },
        link: '/settings/users',
        icon: 'user-card',
        permission: PERM.usersManage,
      },
      {
        id: 'settings-roles',
        name: { ar: 'الصلاحيات', en: 'Roles' },
        link: '/settings/roles',
        icon: 'lock-password',
        permission: PERM.rolesManage,
      },
      {
        id: 'settings-sections',
        name: { ar: 'الاقسام', en: 'Sections' },
        link: '/settings/sections',
        icon: 'layer',
        permission: PERM.sectionsManage,
      },
    ],
  },
];
