import { Localized } from '@space/core-translate';

import { SidebarLink } from '../layout/dashboard/components/sidebar/interfaces/sidebar.interface';
import { PERM } from '../permissions/perm-keys';
import { FEATURE } from '../system/features.service';

/**
 * The lab's MENU PAGES — Accounting, Catalogue, Settings — each a page of
 * cards (`MenuPage`, at the menu's `path`) and ONE entry in the sidebar, in
 * place of the dozen links the sidebar used to list for it.
 *
 * Each link carries the same gates a sidebar link does (`permission`,
 * `feature`, `deployment`, `desktop`) and is shown by the same rules
 * (`SidebarServices.visibleLinks`), so the page never offers a screen the
 * sidebar would have hidden, and a menu with nothing the user may open is not
 * in the sidebar at all. A screen these list also gets its menu as the first
 * crumb of its trail (`withMenuCrumbs`), the way back to the page.
 *
 * To add a screen to a menu: a link here, with its line of description. The
 * sidebar, the page and the crumb follow.
 */

/** A card on a menu page: a sidebar link with an icon of its own and a line saying what is behind it. */
export interface MenuLink extends SidebarLink {
  link: string;
  icon: string;
  description: Localized;
}

export interface MenuSection {
  id: string;
  name: Localized;
  links: MenuLink[];
  /**
   * For a menu whose sections are sidebar entries of their own (Settings —
   * `menuSectionEntries`): the entry's icon, and its name when the sidebar says
   * it shorter than the page's heading does.
   */
  icon?: string;
  entryName?: Localized;
}

export type MenuId = 'accounting' | 'catalogue' | 'settings';

export interface MenuDefinition {
  id: MenuId;
  /** Where its page is, and what its sidebar entry opens. */
  path: string;
  name: Localized;
  icon: string;
  /** Transloco keys for the page head and the crumb. */
  titleKey: string;
  descriptionKey: string;
  sections: MenuSection[];
}

const ACCOUNTING: MenuDefinition = {
  id: 'accounting',
  path: '/accounting',
  name: { ar: 'الحسابات', en: 'Accounting' },
  icon: 'wallet',
  titleKey: 'lis.menus.accounting.title',
  descriptionKey: 'lis.menus.accounting.description',
  sections: [
    {
      id: 'takings',
      name: { ar: 'الفواتير والتحصيل', en: 'Billing and takings' },
      links: [
        {
          id: '/invoices',
          name: { ar: 'الفواتير', en: 'Invoices' },
          description: { ar: 'فاتورة كل زيارة: ما حُسب وما دُفع وما تبقى.', en: 'Every visit’s bill: what was charged, paid and is still owed.' },
          link: '/invoices',
          icon: 'bills',
          permission: PERM.invoicesView,
        },
        {
          id: '/payments',
          name: { ar: 'المدفوعات', en: 'Payments' },
          description: { ar: 'المبالغ المحصّلة، ومن حصّلها وكيف — والملغاة محفوظة في السجل.', en: 'Money taken, by whom and how — cancelled payments kept on record.' },
          link: '/payments',
          icon: 'money',
          permission: PERM.paymentsView,
        },
        {
          id: '/daily-closing',
          name: { ar: 'الإقفال اليومي', en: 'Daily closing' },
          description: { ar: 'إقفال اليوم: المحصّل مقابل المصروفات.', en: 'Closing the day: the takings against the expenses.' },
          link: '/daily-closing',
          icon: 'sales',
          permission: PERM.dailyClosingView,
        },
        {
          id: '/monthly-closing',
          name: { ar: 'التقفيل الشهري', en: 'Monthly closing' },
          description: {
            ar: 'حسابات الشهر وصافي ربحه، وعمولات الأطباء ومساعديهم: المستحق والمدفوع والمتبقي.',
            en: 'The month’s accounts and profit, and the doctors’ and assistants’ commissions: earned, paid and left.',
          },
          link: '/monthly-closing',
          icon: 'calendar',
          permission: PERM.monthlyClosingView,
        },
      ],
    },
    {
      id: 'insurance',
      name: { ar: 'التأمين', en: 'Insurance' },
      links: [
        {
          id: '/insurance/companies',
          name: { ar: 'شركات التأمين', en: 'Insurance companies' },
          description: { ar: 'الشركات التي يحاسبها المعمل، وما تغطيه كل منها.', en: 'The insurers the lab bills, and what each one covers.' },
          link: '/insurance/companies',
          icon: 'badge-check',
          permission: PERM.insuranceView,
        },
        {
          id: '/insurance/claims',
          name: { ar: 'المطالبات', en: 'Claims' },
          description: { ar: 'ما يطالب به المعمل كل شركة، وما سُدّد منه.', en: 'What the lab claims from each insurer, and what was settled.' },
          link: '/insurance/claims',
          icon: 'file-text',
          permission: PERM.insuranceView,
        },
      ],
    },
    {
      id: 'spending',
      name: { ar: 'المصروفات والموردون', en: 'Spending and suppliers' },
      links: [
        {
          id: '/expenses',
          name: { ar: 'المصروفات', en: 'Expenses' },
          description: { ar: 'ما يصرفه المعمل، يومًا بيوم.', en: 'What the lab pays out, day by day.' },
          link: '/expenses',
          icon: 'money-out',
          permission: PERM.expensesView,
        },
        {
          id: '/expenses/summary',
          name: { ar: 'ملخص المصروفات', en: 'Expenses summary' },
          description: { ar: 'المصروفات حسب البند خلال فترة.', en: 'Spending by category over a period.' },
          link: '/expenses/summary',
          icon: 'pie-chart',
          permission: PERM.expensesView,
        },
        {
          id: '/expenses/categories',
          name: { ar: 'بنود المصروفات', en: 'Expense categories' },
          description: { ar: 'البنود التي تُصنّف تحتها المصروفات.', en: 'The headings expenses are filed under.' },
          link: '/expenses/categories',
          icon: 'layer',
          permission: PERM.expensesView,
        },
        {
          id: '/suppliers',
          name: { ar: 'الموردون', en: 'Suppliers' },
          description: { ar: 'من يشتري منهم المعمل، وما صُرف لدى كل منهم.', en: 'Who the lab buys from, and what was spent with each.' },
          link: '/suppliers',
          icon: 'shipping-truck',
          permission: PERM.suppliersView,
        },
        {
          id: '/supplier-bills',
          name: { ar: 'فواتير الموردين', en: 'Supplier bills' },
          description: { ar: 'ما على المعمل لمورّديه، ولمن.', en: 'What the lab owes its suppliers, and to whom.' },
          link: '/supplier-bills',
          icon: 'bills',
          permission: PERM.supplierBillsView,
        },
      ],
    },
    {
      id: 'tax',
      name: { ar: 'الضرائب', en: 'Tax' },
      links: [
        {
          id: '/taxes',
          name: { ar: 'الضرائب', en: 'Taxes' },
          description: { ar: 'إعدادات الضريبة وأكوادها — معطلة حتى يفعّلها المعمل.', en: 'The lab’s tax settings and codes — off until the lab turns them on.' },
          link: '/taxes',
          icon: 'percent',
          permission: PERM.taxCodesView,
        },
      ],
    },
  ],
};

const CATALOGUE: MenuDefinition = {
  id: 'catalogue',
  path: '/catalogue',
  name: { ar: 'الكتالوج', en: 'Catalogue' },
  icon: 'flask',
  titleKey: 'lis.menus.catalogue.title',
  descriptionKey: 'lis.menus.catalogue.description',
  sections: [
    {
      id: 'tests',
      name: { ar: 'التحاليل', en: 'Tests' },
      links: [
        {
          id: '/test-definitions',
          name: { ar: 'التحاليل', en: 'Tests' },
          description: { ar: 'كل تحليل يجريه المعمل: عناصره وعينته وسعره وتقريره.', en: 'Every analysis the lab performs: its parameters, sample, price and report.' },
          link: '/test-definitions',
          icon: 'cube',
          permission: PERM.testDefinitionsView,
        },
        {
          id: '/lab-parameters',
          name: { ar: 'المؤشرات', en: 'Parameters' },
          description: {
            ar: 'العناصر التي تتكون منها التحاليل — وحداتها وقيمها المرجعية تُعدّل مرة واحدة للجميع.',
            en: 'The readings tests are made of — units and reference values, edited once for all of them.',
          },
          link: '/lab-parameters',
          icon: 'flask',
          permission: PERM.labParametersView,
        },
        {
          id: '/test-categories',
          name: { ar: 'فئات التحاليل', en: 'Test categories' },
          description: { ar: 'الأقسام التي تُصنّف تحتها التحاليل.', en: 'The departments tests are filed under.' },
          link: '/test-categories',
          icon: 'layer',
          permission: PERM.testCategoriesView,
        },
        {
          id: '/test-groups',
          name: { ar: 'مجموعات التحاليل', en: 'Test groups' },
          description: { ar: 'تحاليل تُطلب معًا باختيار واحد في الاستقبال.', en: 'Tests ordered together, in one pick at reception.' },
          link: '/test-groups',
          icon: 'list-plus',
          permission: PERM.testGroupsView,
        },
        {
          id: '/reference-profiles',
          name: { ar: 'بروفايلات المرجع', en: 'Reference profiles' },
          description: { ar: 'القيم المرجعية حسب العمر والنوع والحالة.', en: 'Reference values by age, sex and condition.' },
          link: '/reference-profiles',
          icon: 'scale',
          permission: PERM.referenceProfilesView,
        },
        {
          id: '/catalogue/reference-updates',
          name: { ar: 'تحديثات المنصة', en: 'Platform updates' },
          description: {
            ar: 'القيم المرجعية التي صحّحتها المنصة بعد استيرادها — قارنها بنسختك وخذ ما تريد.',
            en: 'Reference values the platform corrected after you imported them — compare and take them.',
          },
          link: '/catalogue/reference-updates',
          icon: 'cloud-download',
          permission: PERM.catalogueView,
        },
        {
          id: '/microbiology',
          name: { ar: 'المزارع والحساسية', en: 'Cultures & sensitivities' },
          description: { ar: 'الميكروبات والمضادات الحيوية ومجموعاتها، لإدخال المزارع.', en: 'Organisms, antibiotics and their panels, for entering cultures.' },
          link: '/microbiology',
          icon: 'flask',
          permission: PERM.testDefinitionsView,
        },
      ],
    },
    {
      id: 'prices',
      name: { ar: 'الأسعار', en: 'Prices' },
      links: [
        {
          id: '/price-lists',
          name: { ar: 'قوائم الأسعار', en: 'Price lists' },
          description: { ar: 'سعر كل تحليل — للأفراد ولكل تعاقد.', en: 'What each test costs — for walk-ins, and for each contract.' },
          link: '/price-lists',
          icon: 'tax',
          permission: PERM.priceListsView,
        },
      ],
    },
    {
      id: 'printed',
      name: { ar: 'التقارير المطبوعة', en: 'Printed reports' },
      links: [
        {
          id: '/report-templates',
          name: { ar: 'قوالب التقارير', en: 'Report templates' },
          description: { ar: 'طريقة طباعة نتيجة كل تحليل.', en: 'How each test’s result prints.' },
          link: '/report-templates',
          icon: 'file',
          permission: PERM.reportTemplatesView,
        },
        {
          id: '/report-letterhead',
          name: { ar: 'ترويسة التقارير', en: 'Report letterhead' },
          description: { ar: 'الترويسة والتذييل في كل تقرير، تُصمَّم مرة واحدة.', en: 'The header and footer every report prints, designed once.' },
          link: '/report-letterhead',
          icon: 'file-text',
          permission: PERM.reportTemplatesView,
        },
      ],
    },
  ],
};

const SETTINGS: MenuDefinition = {
  id: 'settings',
  path: '/settings',
  name: { ar: 'الإعدادات', en: 'Settings' },
  icon: 'settings',
  titleKey: 'lis.menus.settings.title',
  descriptionKey: 'lis.menus.settings.description',
  sections: [
    {
      id: 'laboratory',
      name: { ar: 'المعمل والمستخدمون', en: 'The laboratory and its users' },
      // In the sidebar: «الإعدادات», opening onto the lab, its branches, users and roles.
      entryName: { ar: 'الإعدادات', en: 'Settings' },
      icon: 'settings',
      links: [
        {
          id: '/lab-profile',
          name: { ar: 'بيانات المعمل', en: 'Lab profile' },
          description: { ar: 'اسم المعمل وشعاره وبيانات الاتصال كما تطبعها التقارير.', en: 'The lab’s name, logo and contact details, as reports print them.' },
          link: '/lab-profile',
          icon: 'certificate',
          permission: PERM.labProfileView,
        },
        {
          id: '/visit-settings',
          name: { ar: 'إعدادات الزيارة', en: 'Visit settings' },
          description: {
            ar: 'خطوات الزيارة: السحب والاعتماد، الطباعة والواتساب قبل الاعتماد، وما يُطبع عند حفظ الزيارة.',
            en: 'A visit’s steps: collection and approval, printing and WhatsApp before approval, and what prints when a visit is saved.',
          },
          link: '/visit-settings',
          icon: 'workflow',
          permission: PERM.labProfileView,
        },
        {
          id: '/lab-site',
          name: { ar: 'موقع المعمل', en: 'Lab website' },
          description: {
            ar: 'صفحة باسم معملك على الإنترنت: الخدمات والفروع والتحاليل والتواصل.',
            en: 'Your laboratory’s own page on the internet: services, branches, tests and contacts.',
          },
          link: '/lab-site',
          icon: 'website',
          permission: PERM.labProfileView,
        },
        {
          id: '/branches',
          name: { ar: 'الفروع', en: 'Branches' },
          description: { ar: 'فروع المعمل ونقاط سحب العينات.', en: 'The lab’s branches and collection points.' },
          link: '/branches',
          icon: 'store',
          permission: PERM.branchesView,
        },
        {
          id: '/users',
          name: { ar: 'المستخدمون', en: 'Users' },
          description: { ar: 'من يسجّل الدخول، وبأي دور.', en: 'Who signs in, and with which role.' },
          link: '/users',
          icon: 'users',
          permission: PERM.usersView,
        },
        {
          id: '/roles',
          name: { ar: 'الأدوار', en: 'Roles' },
          description: { ar: 'ما يحق لكل دور أن يراه ويفعله.', en: 'What each role may see and do.' },
          link: '/roles',
          icon: 'lock-password',
          permission: PERM.rolesView,
        },
      ],
    },
    {
      id: 'connections',
      name: { ar: 'الربط والرسائل', en: 'Connections and messages' },
      entryName: { ar: 'الربط', en: 'Connections' },
      icon: 'link',
      links: [
        {
          // Two gates: the PLAN must include WhatsApp, and the role must see it.
          id: '/whatsapp',
          name: { ar: 'واتساب', en: 'WhatsApp' },
          description: { ar: 'رقم المعمل: ربطه وصيغة الرسائل والإعدادات.', en: 'The lab’s own number: linking it, the wording and the switches.' },
          link: '/whatsapp',
          icon: 'whatsapp',
          permission: PERM.whatsappView,
          feature: FEATURE.whatsapp,
        },
        {
          id: '/whatsapp/messages',
          name: { ar: 'سجل رسائل واتساب', en: 'WhatsApp message log' },
          description: { ar: 'كل رسالة أُرسلت، وهل وصلت.', en: 'Every message sent, and whether it arrived.' },
          link: '/whatsapp/messages',
          icon: 'logs',
          permission: PERM.whatsappView,
          feature: FEATURE.whatsapp,
        },
        {
          // No plan gate: the link and the QR work without WhatsApp; only the phone sign-in needs it.
          id: '/online-results',
          name: { ar: 'نتائج المرضى أونلاين', en: 'Patients’ results online' },
          description: {
            ar: 'رابط وكود QR لكل زيارة، ودخول المريض برقم هاتفه ليرى نتائجه ويحمّلها.',
            en: 'A link and a QR code for every visit, and the patient signing in with their phone to see and download their results.',
          },
          link: '/online-results',
          icon: 'qr-code',
          permission: PERM.labProfileView,
          // Cloud only: an offline server offers no link and prints no QR (CLAUDE.md).
          deployment: 'cloud',
        },
        {
          id: '/instruments',
          name: { ar: 'أجهزة التحاليل', en: 'Analysers' },
          description: { ar: 'الأجهزة التي ترسل نتائجها إلى المعمل.', en: 'The analysers that send their results to the lab.' },
          link: '/instruments',
          icon: 'cpu',
          permission: PERM.instrumentsView,
          feature: FEATURE.instruments,
        },
        {
          id: '/instrument-connectors',
          name: { ar: 'برامج الربط', en: 'Connectors' },
          description: { ar: 'البرامج التي تربط الأجهزة بالمعمل.', en: 'The programs that link the analysers to the lab.' },
          link: '/instrument-connectors',
          icon: 'link',
          permission: PERM.instrumentsView,
          feature: FEATURE.instruments,
        },
        {
          id: '/instrument-messages',
          name: { ar: 'رسائل الأجهزة', en: 'Analyser messages' },
          description: { ar: 'ما أرسله كل جهاز، وما حدث له.', en: 'What each analyser sent, and what became of it.' },
          link: '/instrument-messages',
          icon: 'logs',
          permission: PERM.instrumentMessagesView,
          feature: FEATURE.instruments,
        },
        {
          // No plan gate: the laboratory brings its own keys and pays its own provider.
          id: '/ai',
          name: { ar: 'الذكاء الاصطناعي', en: 'AI' },
          description: {
            ar: 'اربط مزوّد الذكاء الاصطناعي بمفتاحك، واختر لغة الردود وأسلوبها، وجرّبه، وتابع الاستخدام.',
            en: 'Connect your AI provider with your own key, choose how answers read, try it, and follow the usage.',
          },
          link: '/ai',
          icon: 'sparkles',
          permission: PERM.aiView,
        },
        {
          // D37: an online laboratory keeps working when a branch's internet is cut. Cloud only: a copy is OF the cloud.
          id: '/working-offline',
          name: { ar: 'العمل بدون إنترنت', en: 'Working without internet' },
          description: {
            ar: 'نسخة من المعمل على جهاز في كل فرع تتحدث مع كل تغيير، يشتغل عليها الفرع لو النت فصل، وشغله يتبعت أول ما يرجع.',
            en: 'A copy of the laboratory on a PC in each branch, kept current with every change, for the branch to work on when the internet is cut — its work sent when it is back.',
          },
          link: '/working-offline',
          icon: 'cloud-download',
          permission: PERM.branchCopiesView,
          deployment: 'cloud',
        },
        {
          // D40: an OFFLINE laboratory's main server — its branches' own servers, syncing through its Space Link.
          id: '/branch-servers',
          name: { ar: 'سيرفرات الفروع', en: 'Branch servers' },
          description: {
            ar: 'سيرفر في كل فرع شغال لوحده ويتزامن مع السيرفر الرئيسي ده عن طريق Space Link، والتعديلات اللي محتاجة مراجعة.',
            en: 'A server in each branch that works on its own and syncs with this main server through Space Link — and the changes waiting for a person.',
          },
          link: '/branch-servers',
          icon: 'storage',
          permission: PERM.branchCopiesView,
          feature: FEATURE.link,
          deployment: 'offline',
        },
        {
          // The desktop app only: where its bridge to this PC exists.
          id: '/this-pc',
          name: { ar: 'هذا الجهاز', en: 'This PC' },
          description: {
            ar: 'هذا الكمبيوتر: برنامج ربط الأجهزة وخادم المعمل والأجهزة المقترنة.',
            en: 'This computer: its analyser connector, its laboratory server, the PCs paired with it.',
          },
          link: '/this-pc',
          icon: 'pc',
          desktop: true,
        },
      ],
    },
    {
      id: 'data',
      name: { ar: 'البيانات والترخيص', en: 'Data and licence' },
      entryName: { ar: 'البيانات', en: 'Data' },
      icon: 'database',
      links: [
        {
          id: '/data-restore',
          name: { ar: 'استعادة البيانات', en: 'Restore old data' },
          description: { ar: 'نقل تاريخ المعمل الجديد من النظام الذي كان يستخدمه.', en: 'Bring a new laboratory’s history over from the system it used before.' },
          link: '/data-restore',
          icon: 'history',
          permission: PERM.dataRestoreView,
        },
        {
          // A person checks; nothing merges by itself (the owner, 2026-12-01).
          id: '/merge/patients',
          name: { ar: 'المرضى المكررون', en: 'Duplicate patients' },
          description: {
            ar: 'ملفات بنفس الاسم: راجعها وادمج ملفات الشخص نفسه في ملف واحد بزياراته ونتائجه وفواتيره.',
            en: 'Files under the same name: check them, and fold one person’s files into one, with their visits, results and invoices.',
          },
          link: '/merge/patients',
          icon: 'merge',
          permission: PERM.patientsMerge,
        },
        {
          id: '/merge/doctors',
          name: { ar: 'الأطباء المكررون', en: 'Duplicate doctors' },
          description: {
            ar: 'الطبيب نفسه مكتوب بأكثر من طريقة: ادمجه في اسم واحد تتبعه كل زياراته.',
            en: 'One doctor typed more than one way: fold the spellings into one, and every visit follows.',
          },
          link: '/merge/doctors',
          icon: 'merge',
          permission: PERM.doctorsMerge,
        },
        {
          // An offline laboratory's own server only.
          id: '/license',
          name: { ar: 'الترخيص', en: 'Licence' },
          description: { ar: 'ترخيص المعمل: حالته وتثبيت ترخيص جديد.', en: 'This laboratory’s licence: its state, and installing a new one.' },
          link: '/license',
          icon: 'badge-check',
          permission: PERM.labProfileView,
          // A branch server (D40) holds a licence of its own too.
          deployment: ['offline', 'branch'],
        },
        {
          id: '/move-online',
          name: { ar: 'الانتقال إلى الأونلاين', en: 'Move online' },
          description: { ar: 'نقل هذا المعمل من النسخة المحلية إلى الأونلاين.', en: 'Move this offline laboratory to the cloud.' },
          link: '/move-online',
          icon: 'cloud-upload',
          permission: PERM.labProfileUpdate,
          deployment: 'offline',
        },
      ],
    },
  ],
};

export const MENUS: Record<MenuId, MenuDefinition> = { accounting: ACCOUNTING, catalogue: CATALOGUE, settings: SETTINGS };

/** Every link a menu's page offers. */
export function menuLinks(menu: MenuDefinition): MenuLink[] {
  return menu.sections.flatMap((section) => section.links);
}

/**
 * Whether the sidebar lights a menu's entry at `url`: on its page, and on every
 * screen the page lists — with their own sub-pages (`/expenses/deleted`,
 * `/price-lists/new`) — since those screens have no entry of their own.
 */
export function menuLitAt(url: string, entry: SidebarLink): boolean {
  // A submenu's entry too: lit while one of its screens, or a sub-page of one, is open.
  const links = entry.hub ?? entry.submenu;
  if (!links) return false;
  const path = url.split(/[?#]/)[0];
  const under = (link?: string) => !!link && link !== '/' && (path === link || path.startsWith(`${link}/`));
  return under(entry.link) || links.some((link) => under(link.link));
}

/** The sidebar's one entry for a menu: opens its page, shown while the user may open anything on it. */
export function menuEntry(menu: MenuDefinition): SidebarLink {
  return { id: menu.path, name: menu.name, link: menu.path, icon: menu.icon, hub: menuLinks(menu) };
}

/**
 * A menu's SECTIONS as sidebar entries of their own, each opening a submenu of
 * its screens — how Settings is shown (the owner, 2026-11-24: «الإعدادات» with
 * branches, roles…, «الربط» with its screens). The submenus are the page's own
 * links, gates and all: a card added to the menu is in the sidebar too, and an
 * entry with nothing the user may open is not there at all. The menu's page
 * stays, as the first crumb of every screen on it.
 */
export function menuSectionEntries(menu: MenuDefinition): SidebarLink[] {
  return menu.sections.map((section) => ({
    id: `${menu.path}/${section.id}`,
    name: section.entryName ?? section.name,
    icon: section.icon ?? menu.icon,
    submenu: section.links,
  }));
}
