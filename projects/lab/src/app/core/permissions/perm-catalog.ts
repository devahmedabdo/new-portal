import { LocalizedText } from '@space/core-translate';

/**
 * The grouped permission catalogue the role editor renders (API guide
 * section 3): groups -> modules -> permissions, each `{ code, name }`.
 *
 * The backend owns the authoritative list in `TENANT_PERMISSIONS`, but exposes
 * no endpoint for it, so the same table is mirrored here — module keys, the
 * actions each one supports, and bilingual labels. Roles still validate
 * server-side: an unknown code fails with `422 invalid_permission`, so a stale
 * entry here surfaces as a save error rather than a silent grant.
 */

export type PermAction =
  | 'view'
  | 'create'
  | 'update'
  | 'delete'
  | 'hard_delete'
  | 'restore'
  | 'view_deleted'
  | 'export'
  | 'view_all'
  /** Only the catalogue module: pulling the platform catalogue into this lab. */
  | 'import'
  /**
   * Telling a connected device or number to DO something — for the lab,
   * linking and unlinking its WhatsApp number. Separate from `update`, which is
   * the wording and the switches (backend `PermissionCode.COMMAND`).
   */
  | 'command'
  /**
   * Printing, saving or sending the results of a visit still owing money
   * (backend `PermissionCode.RELEASE_UNPAID`, 2026-12-09). Without it the
   * server refuses the report of a visit with a balance due.
   */
  | 'release_unpaid';

/** One permission checkbox in the role editor. */
export interface PermissionEntry {
  code: string;
  action: PermAction;
  name: LocalizedText;
}

export interface PermissionModule {
  key: string;
  name: LocalizedText;
  permissions: PermissionEntry[];
}

export interface PermissionGroup {
  key: string;
  name: LocalizedText;
  modules: PermissionModule[];
}

/** Action labels, shared by every module (API guide section 3, "Actions"). */
const ACTION_NAMES: Record<PermAction, LocalizedText> = {
  view: { ar: 'عرض', en: 'View' },
  create: { ar: 'إضافة', en: 'Create' },
  update: { ar: 'تعديل', en: 'Update' },
  delete: { ar: 'حذف', en: 'Delete' },
  hard_delete: { ar: 'حذف نهائي', en: 'Permanent delete' },
  restore: { ar: 'استرجاع', en: 'Restore' },
  view_deleted: { ar: 'عرض المحذوف', en: 'View deleted' },
  export: { ar: 'تصدير', en: 'Export' },
  view_all: { ar: 'كل الفروع', en: 'All branches' },
  import: { ar: 'استيراد', en: 'Import' },
  // The backend's `PermissionNames.COMMAND`. A module whose command is one
  // specific act names it instead — see `labels` on WhatsApp below.
  command: { ar: 'إرسال أوامر', en: 'Send commands' },
  release_unpaid: { ar: 'طباعة وإرسال نتيجة غير مدفوعة', en: 'Print & send unpaid results' },
};

/** Full CRUD + soft-delete + export, as `patients`, `users` and `roles` have. */
const FULL: PermAction[] = [
  'view',
  'create',
  'update',
  'delete',
  'hard_delete',
  'restore',
  'view_deleted',
  'export',
  'view_all',
];

/** Catalogue + soft delete, without hard delete or export. */
const CATALOGUE: PermAction[] = ['view', 'create', 'update', 'delete', 'restore'];

interface ModuleSpec {
  key: string;
  name: LocalizedText;
  actions: PermAction[];
  /**
   * What an action means IN THIS MODULE, when the shared word would leave an
   * administrator guessing — "create" on WhatsApp is sending a message. Only
   * the label changes; the code is still `<module>:<action>`.
   */
  labels?: Partial<Record<PermAction, LocalizedText>>;
}

interface GroupSpec {
  key: string;
  name: LocalizedText;
  modules: ModuleSpec[];
}

const SPEC: GroupSpec[] = [
  {
    key: 'lab',
    name: { ar: 'المعمل', en: 'Lab' },
    modules: [
      {
        // The landing page's charts. Each block inside still needs its own
        // module's view — the money only with payments / invoices / expenses.
        key: 'dashboard',
        name: { ar: 'لوحة المعلومات', en: 'Dashboard' },
        actions: ['view'],
      },
      {
        // The reports. Each one also needs the view of the module it reads —
        // revenue invoices:view, the staff report users:view.
        key: 'analytics',
        name: { ar: 'التقارير', en: 'Reports' },
        actions: ['view', 'export'],
      },
      { key: 'patients', name: { ar: 'المرضى', en: 'Patients' }, actions: FULL },
      {
        key: 'test-categories',
        name: { ar: 'فئات التحاليل', en: 'Test categories' },
        actions: CATALOGUE,
      },
      {
        key: 'test-definitions',
        name: { ar: 'التحاليل', en: 'Test definitions' },
        actions: [...CATALOGUE, 'export', 'view_all'],
      },
      {
        // The lab's own bundles of tests. A shortcut only: adding one to a
        // visit adds its tests, each priced from the price list as usual.
        key: 'test-groups',
        name: { ar: 'مجموعات التحاليل', en: 'Test groups' },
        actions: CATALOGUE,
      },
      {
        // The shared parameter catalogue. Its own grant: an interval edited here
        // changes how every test measuring that parameter flags.
        key: 'lab-parameters',
        name: { ar: 'المؤشرات', en: 'Parameters' },
        actions: [...CATALOGUE, 'export', 'view_all'],
      },
      {
        // Pulling the platform catalogue in. Writes categories, tests, parameters,
        // profiles and prices in one call — a bigger grant than adding one test.
        key: 'catalogue',
        name: { ar: 'استيراد كتالوج التحاليل', en: 'Catalogue import' },
        actions: ['view', 'import'],
      },
      {
        // A new laboratory's history from its old system: patients, visits,
        // results, money and catalogue entries in one go — its own grant.
        key: 'data-restore',
        name: { ar: 'استعادة البيانات من النظام القديم', en: 'Restore from the old system' },
        actions: ['view', 'import'],
      },
      {
        key: 'price-lists',
        name: { ar: 'قوائم الأسعار', en: 'Price lists' },
        actions: CATALOGUE,
      },
      {
        // `delete` CANCELS a visit and its invoice (`PATCH /visits/:id/cancel`).
        key: 'visits',
        name: { ar: 'الزيارات', en: 'Visits' },
        actions: ['view', 'create', 'update', 'delete', 'export', 'view_all'],
        labels: {
          delete: { ar: 'إلغاء الزيارات', en: 'Cancel visits' },
        },
      },
      {
        key: 'results',
        name: { ar: 'النتائج', en: 'Results' },
        actions: ['view', 'create', 'update'],
      },
      {
        key: 'critical-alerts',
        name: { ar: 'التنبيهات الحرجة', en: 'Critical alerts' },
        actions: ['view', 'update'],
      },
      {
        key: 'reference-profiles',
        name: { ar: 'بروفايلات المرجع', en: 'Reference profiles' },
        actions: CATALOGUE,
      },
      {
        key: 'report-templates',
        name: { ar: 'قوالب التقارير', en: 'Report templates' },
        actions: CATALOGUE,
      },
      {
        key: 'lab-reports',
        name: { ar: 'تقارير النتائج', en: 'Lab reports' },
        actions: ['view', 'release_unpaid'],
      },
    ],
  },
  {
    key: 'accounting',
    name: { ar: 'الحسابات', en: 'Accounting' },
    modules: [
      {
        key: 'invoices',
        name: { ar: 'الفواتير', en: 'Invoices' },
        actions: ['view', 'update'],
      },
      {
        // `delete` CANCELS a payment: it is kept, marked, and the invoice owes
        // its amount again (`PATCH /payments/:id/cancel`).
        key: 'payments',
        name: { ar: 'المدفوعات', en: 'Payments' },
        actions: ['view', 'create', 'delete'],
        labels: {
          delete: { ar: 'إلغاء المدفوعات', en: 'Cancel payments' },
        },
      },
      {
        key: 'insurance',
        name: { ar: 'التأمين', en: 'Insurance' },
        actions: CATALOGUE,
      },
      {
        key: 'daily-closing',
        name: { ar: 'الإقفال اليومي', en: 'Daily closing' },
        actions: ['view', 'create'],
      },
      {
        // Expenses and their categories share one grant, as on the backend
        // (catalogue CRUD + view_deleted + export + view_all).
        key: 'expenses',
        name: { ar: 'المصروفات', en: 'Expenses' },
        actions: [...CATALOGUE, 'view_deleted', 'export', 'view_all'],
      },
      {
        // The supplier directory. `view` is also what an expense's supplier
        // picker reads; a supplier's spending summary needs `expenses:view` too.
        key: 'suppliers',
        name: { ar: 'الموردون', en: 'Suppliers' },
        actions: [...CATALOGUE, 'view_deleted'],
      },
      {
        // What is owed to suppliers. Paying a bill records an expense, so it
        // also needs `expenses:create`.
        key: 'supplier-bills',
        name: { ar: 'فواتير الموردين', en: 'Supplier bills' },
        actions: [...CATALOGUE, 'view_deleted'],
        labels: {
          update: { ar: 'تعديل الفواتير وسدادها', en: 'Edit and pay bills' },
        },
      },
      {
        // The codes and the lab's tax settings are one module: `update` on
        // it is also what turns tax on for every invoice issued after.
        key: 'tax-codes',
        name: { ar: 'الضرائب', en: 'Taxes' },
        actions: [...CATALOGUE, 'view_deleted'],
        labels: {
          update: { ar: 'تعديل الأكواد والإعدادات', en: 'Edit codes and settings' },
        },
      },
    ],
  },
  {
    key: 'admin',
    name: { ar: 'الإدارة', en: 'Administration' },
    modules: [
      { key: 'users', name: { ar: 'المستخدمون', en: 'Users' }, actions: FULL },
      { key: 'roles', name: { ar: 'الأدوار', en: 'Roles' }, actions: FULL },
      { key: 'branches', name: { ar: 'الفروع', en: 'Branches' }, actions: CATALOGUE },
      {
        key: 'lab-profile',
        name: { ar: 'بيانات المعمل', en: 'Lab profile' },
        actions: ['view', 'update'],
      },
      {
        key: 'audit_logs',
        name: { ar: 'سجل النشاط', en: 'Audit log' },
        actions: ['view', 'hard_delete'],
      },
    ],
  },
  {
    // The backend's `Integrations` group (`TENANT_PERMISSIONS`).
    key: 'integrations',
    name: { ar: 'التكاملات', en: 'Integrations' },
    modules: [
      {
        // view: link status and the send log · create: send a result or a test ·
        // update: the message wording and switches · command: link or unlink
        // the lab's number (a QR scan — a physical act on a phone).
        key: 'whatsapp',
        name: { ar: 'واتساب', en: 'WhatsApp' },
        actions: ['view', 'create', 'update', 'command'],
        labels: {
          create: { ar: 'إرسال الرسائل', en: 'Send messages' },
          update: { ar: 'تعديل الإعدادات', en: 'Edit settings' },
          command: { ar: 'ربط الرقم وإلغاء ربطه', en: 'Link / unlink the number' },
        },
      },
      {
        // The analysers and their code tables, and the connectors that hold
        // their links. `update` also issues a connector a new key.
        key: 'instruments',
        name: { ar: 'أجهزة التحاليل', en: 'Analysers' },
        actions: ['view', 'create', 'update', 'delete', 'restore', 'view_deleted'],
      },
      {
        // view: the message log · update: assign, retry or dismiss what the inbox holds.
        key: 'instrument_messages',
        name: { ar: 'رسائل الأجهزة', en: 'Analyser messages' },
        actions: ['view', 'update'],
        labels: {
          update: { ar: 'معالجة الرسائل المعلقة', en: 'Resolve the inbox' },
        },
      },
    ],
  },
  {
    key: 'documents',
    name: { ar: 'المستندات', en: 'Documents' },
    modules: [
      {
        key: 'exports',
        name: { ar: 'ملفات التصدير', en: 'Exports' },
        actions: ['view_all'],
      },
    ],
  },
];

/** The catalogue the role editor renders. */
export const PERMISSION_CATALOG: readonly PermissionGroup[] = SPEC.map((group) => ({
  key: group.key,
  name: group.name,
  modules: group.modules.map((module) => ({
    key: module.key,
    name: module.name,
    permissions: module.actions.map((action) => ({
      code: `${module.key}:${action}`,
      action,
      name: module.labels?.[action] ?? ACTION_NAMES[action],
    })),
  })),
}));

/** Every valid permission code — used to drop stale codes off a loaded role. */
export const ALL_PERMISSION_CODES: readonly string[] = PERMISSION_CATALOG.flatMap(
  (group) => group.modules.flatMap((module) => module.permissions.map((p) => p.code)),
);
