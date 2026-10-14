import { Localized } from '@space/core-translate';

/** One navigation entry. */
export interface NavLink {
  /** Stable across renames — what the active state keys on. */
  id: string;
  name: Localized;
  link: string;
  icon: string;
  /** Marks the entry that starts a new task rather than opening a screen. */
  accent?: boolean;
}

export interface NavSection {
  id: string;
  name: Localized;
  items: NavLink[];
}

/**
 * The convoys navigation.
 *
 * The previous app carried five links in a header bar — اضافة, المرضي,
 * الحسابات, الاعدادات, قائمة الاسعار — plus a sixth (the lab helper) that was
 * only reachable by clicking the logo, so the person it was written for had no
 * way of finding it. Everything is in the rail here, split by who is holding
 * the tablet:
 *
 *  - work    the registration desk and the bench, during a convoy
 *  - manage  the things set up before one and reviewed after it
 */
export const CONVOYS_NAV: NavSection[] = [
  {
    id: 'work',
    name: { ar: 'العمل اليومي', en: 'Daily work' },
    items: [
      { id: 'home', name: { ar: 'الرئيسية', en: 'Home' }, link: '/', icon: 'dashboard' },
      {
        id: 'register',
        name: { ar: 'تسجيل مريض', en: 'Register' },
        link: '/register',
        icon: 'user-add',
        accent: true,
      },
      { id: 'visits', name: { ar: 'المرضى', en: 'Patients' }, link: '/visits', icon: 'users' },
      { id: 'lab', name: { ar: 'شاشة المعمل', en: 'Lab' }, link: '/lab', icon: 'flask' },
    ],
  },
  {
    id: 'manage',
    name: { ar: 'الإدارة', en: 'Management' },
    items: [
      { id: 'accounts', name: { ar: 'الحسابات', en: 'Accounts' }, link: '/accounts', icon: 'wallet' },
      {
        id: 'price-list',
        name: { ar: 'قائمة الأسعار', en: 'Price list' },
        link: '/price-list',
        icon: 'list',
      },
      {
        id: 'convoys',
        name: { ar: 'القوافل', en: 'Convoys' },
        link: '/convoys',
        icon: 'shipping-truck',
      },
      {
        id: 'settings',
        name: { ar: 'الإعدادات', en: 'Settings' },
        link: '/settings',
        icon: 'settings',
      },
    ],
  },
];
