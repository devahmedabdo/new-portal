import { LocalizedText } from '@space-core-translate';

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
  | 'view_all';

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
        key: 'price-lists',
        name: { ar: 'قوائم الأسعار', en: 'Price lists' },
        actions: CATALOGUE,
      },
      {
        key: 'visits',
        name: { ar: 'الزيارات', en: 'Visits' },
        actions: ['view', 'create', 'update', 'export', 'view_all'],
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
        actions: ['view'],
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
        key: 'payments',
        name: { ar: 'المدفوعات', en: 'Payments' },
        actions: ['view', 'create'],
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
        key: 'audit_logs',
        name: { ar: 'سجل النشاط', en: 'Audit log' },
        actions: ['view', 'hard_delete'],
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
      name: ACTION_NAMES[action],
    })),
  })),
}));

/** Every valid permission code — used to drop stale codes off a loaded role. */
export const ALL_PERMISSION_CODES: readonly string[] = PERMISSION_CATALOG.flatMap(
  (group) => group.modules.flatMap((module) => module.permissions.map((p) => p.code)),
);
