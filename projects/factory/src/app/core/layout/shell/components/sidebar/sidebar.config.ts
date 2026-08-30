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
  {
    id: 'sidebar.sections.settings',
    name: { ar: 'الإعدادات', en: 'Settings' },
    items: [
      {
        id: '/users',
        name: { ar: 'المستخدمين', en: 'Users' },
        link: '/users',
        icon: 'users',
        permission: PERM.usersView,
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
];
