import { PERM } from '../../../../permissions/perm-keys';
import { SidebarSection } from './sidebar.interface';

/**
 * Portal navigation. The platform has exactly two jobs — run the customers, and
 * run the people who run the platform — plus the library those customers take
 * their catalogue from.
 *
 * **Customers, not laboratories.** The platform hosts laboratories today and
 * will host pharmacies and radiology centres next, so the word on every screen
 * is "customer" and the KIND is a field on the record (`type`). Grouping is the
 * same idea: everything about customers — the customers themselves, the
 * packages they subscribe to and the invoices they are billed on — is one
 * entry, because they are one job seen from three ends.
 *
 * **The library is split by customer kind.** Categories, tests, parameters,
 * reference profiles, report designs and letterheads are all LABORATORY
 * catalogue, so they sit under "Laboratories" inside the library — and a
 * pharmacy's library can sit beside them later without any of this moving.
 *
 * The restore queue is deliberately NOT here. `/tenants/deleted` is reached
 * from the customers list itself, through the button the route declares in
 * `pageHead({ deleted: … })` and gated on the same `tenants:view_deleted` code
 * — the same arrangement the factory app uses for all of its queues. Two doors
 * to one recovery screen is one more than it needs, and the rail is the one
 * that makes a screen looked at twice a year look like daily work.
 *
 * Every entry carries the permission that gates its screen, so an operator
 * without `tenants:view` never sees the customers link. A parent disappears
 * with its last visible child. The guard only hides the route; the server
 * re-checks every call.
 */
export const PORTAL_SIDEBAR: SidebarSection[] = [
  {
    id: 'sidebar.sections.platform',
    name: { ar: 'المنصة', en: 'Platform' },
    items: [
      {
        id: '/',
        name: { ar: 'نظرة عامة', en: 'Overview' },
        link: '/',
        icon: 'dashboard',
      },
      {
        // One entry for the whole customer relationship: who they are, what
        // they subscribe to, and what they were billed.
        id: 'customers',
        name: { ar: 'العملاء', en: 'Customers' },
        icon: 'store',
        submenu: [
          {
            id: '/tenants',
            name: { ar: 'كل العملاء', en: 'All customers' },
            link: '/tenants',
            icon: 'store',
            permission: PERM.tenantsView,
          },
          {
            id: '/plans',
            name: { ar: 'الباقات', en: 'Packages' },
            link: '/plans',
            icon: 'layer',
            permission: PERM.plansView,
          },
          {
            id: '/subscription-invoices',
            name: { ar: 'فواتير الاشتراكات', en: 'Subscription invoices' },
            link: '/subscription-invoices',
            icon: 'bills',
            permission: PERM.plansView,
          },
        ],
      },
      {
        // Each laboratory's page at <code>.spacea.dev and the day its free first year ends.
        // A leaf, not a line of Customers: it carries a number — the pages whose year is over.
        id: '/lab-sites',
        name: { ar: 'مواقع المعامل', en: 'Lab websites' },
        link: '/lab-sites',
        icon: 'website',
        permission: PERM.tenantsView,
        countKey: 'dueSites',
      },
      {
        // An offline laboratory that cancelled its licence on its PC (reset its key for the new one),
        // and a licence seen from another PC — a copy. The number is what waits for the operator.
        id: '/licence-alerts',
        name: { ar: 'تنبيهات التراخيص', en: 'Licence alerts' },
        link: '/licence-alerts',
        icon: 'lock',
        permission: PERM.licencesView,
        countKey: 'licenceAlerts',
      },
      {
        // The platform's own servers, live: every API, the databases, the job
        // queues and the machine. Its own permission — it names internal addresses.
        id: '/system',
        name: { ar: 'حالة السيرفرات', en: 'Servers status' },
        link: '/system',
        icon: 'server',
        permission: PERM.systemView,
      },
      {
        // The laboratory's desktop app as published, and telling customers a new version is out.
        id: '/desktop-app',
        name: { ar: 'تطبيق سطح المكتب', en: 'Desktop app' },
        link: '/desktop-app',
        icon: 'cloud-download',
        permission: PERM.desktopReleasesView,
      },
      {
        // What's new in an update, published to every laboratory's bell and Updates page.
        id: '/release-notes',
        name: { ar: 'ملاحظات التحديثات', en: 'Release notes' },
        link: '/release-notes',
        icon: 'bell',
        permission: PERM.releaseNotesView,
      },
      {
        // What failed at the customers — their screens, the cloud's servers, their
        // own servers and desktop apps. The number beside it is the open ones.
        id: '/errors',
        name: { ar: 'سجل الأخطاء', en: 'Error reports' },
        link: '/errors',
        icon: 'circle-warning',
        permission: PERM.errorReportsView,
        countKey: 'openErrors',
      },
    ],
  },
  {
    // Winning customers: the people we went after, what works, and the demo
    // requests that came in by themselves. Leaves, not one parent: each carries
    // its own number, and a submenu line has no room for one.
    id: 'sidebar.sections.sales',
    name: { ar: 'المبيعات', en: 'Sales' },
    items: [
      {
        // The number is the follow-ups due today.
        id: '/prospects',
        name: { ar: 'العملاء المحتملين', en: 'Prospects' },
        link: '/prospects',
        icon: 'user-add',
        permission: PERM.prospectsView,
        countKey: 'dueProspects',
      },
      {
        // The platform's own WhatsApp: the conversations with prospects, answered here.
        // The number is the chats with something unread.
        id: '/whatsapp',
        name: { ar: 'محادثات واتساب', en: 'WhatsApp conversations' },
        link: '/whatsapp',
        icon: 'whatsapp',
        permission: PERM.whatsappView,
        countKey: 'unreadWhatsapp',
      },
      {
        // Linking the platform's number (a QR on the phone), a test message, unlinking.
        id: '/whatsapp/settings',
        name: { ar: 'ربط واتساب', en: 'WhatsApp link' },
        link: '/whatsapp/settings',
        icon: 'qr-code',
        permission: PERM.whatsappView,
      },
      {
        id: '/prospects/analysis',
        name: { ar: 'تحليل المبيعات', en: 'Sales analysis' },
        link: '/prospects/analysis',
        icon: 'chart-up',
        permission: PERM.prospectsView,
      },
      {
        // Demo requests from the landing; the number is those nobody has called yet.
        id: '/leads',
        name: { ar: 'طلبات الديمو', en: 'Demo requests' },
        link: '/leads',
        icon: 'call',
        permission: PERM.siteLeadsView,
        countKey: 'newLeads',
      },
      {
        // What the laboratories asked for from their own app; the number is the ones nobody has looked at.
        id: '/suggestions',
        name: { ar: 'اقتراحات العملاء', en: 'Customer suggestions' },
        link: '/suggestions',
        icon: 'lamp',
        permission: PERM.tenantsView,
        countKey: 'newSuggestions',
      },
    ],
  },
  {
    id: 'sidebar.sections.library',
    name: { ar: 'المكتبة', en: 'Library' },
    items: [
      {
        // Everything a LABORATORY imports. A second kind of customer gets an
        // entry of its own beside this one, not more items inside it.
        id: 'library/labs',
        name: { ar: 'المعامل', en: 'Laboratories' },
        icon: 'flask',
        submenu: [
          {
            id: '/catalogue/categories',
            name: { ar: 'الأقسام', en: 'Categories' },
            link: '/catalogue/categories',
            icon: 'folder-closed',
            permission: PERM.catalogueView,
          },
          {
            id: '/catalogue/tests',
            name: { ar: 'التحاليل', en: 'Tests' },
            link: '/catalogue/tests',
            icon: 'list',
            permission: PERM.catalogueView,
          },
          {
            // Beside Tests: an analysis links its columns from here, and units,
            // formulas and intervals are edited here once for all of them.
            id: '/catalogue/parameters',
            name: { ar: 'المؤشرات', en: 'Parameters' },
            link: '/catalogue/parameters',
            icon: 'flask',
            permission: PERM.catalogueView,
          },
          {
            id: '/catalogue/profiles',
            name: { ar: 'المعدلات المرجعية', en: 'Reference profiles' },
            link: '/catalogue/profiles',
            icon: 'ruler',
            permission: PERM.catalogueView,
          },
          {
            // The report looks a laboratory's library offers to import.
            id: '/catalogue/report-designs',
            name: { ar: 'تصميمات التقارير', en: 'Report designs' },
            link: '/catalogue/report-designs',
            icon: 'file',
            permission: PERM.catalogueView,
          },
          {
            // The headers and footers those designs point at, and that a
            // laboratory can import on its own.
            id: '/catalogue/letterheads',
            name: { ar: 'الترويسات', en: 'Letterheads' },
            link: '/catalogue/letterheads',
            icon: 'file',
            permission: PERM.catalogueView,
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
        id: '/admins',
        name: { ar: 'المديرين', en: 'Operators' },
        link: '/admins',
        icon: 'users',
        permission: PERM.adminsView,
      },
      {
        id: '/admin-roles',
        name: { ar: 'أدوار المديرين', en: 'Operator roles' },
        link: '/admin-roles',
        icon: 'lock-password',
        permission: PERM.adminRolesView,
      },
    ],
  },
];
