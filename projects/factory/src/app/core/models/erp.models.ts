import { LocalizedText } from '@space/core-translate';

/**
 * Types shared by every factory module — the record metadata the ERP API puts
 * on every document, plus the lookup row shape.
 *
 * The ERP repeats the conventions of the other two APIs: success responses are
 * unwrapped (a list is `{ data, pagination }`, a single record is the record
 * itself), and errors are wrapped and unwrapped again by `error.interceptor.ts`.
 *
 * What it does NOT repeat is multi-tenancy. The ERP is installed once, on site,
 * for one factory: no entity carries a `tenantId`, so nothing here scopes a
 * record to a workspace.
 */

/** MongoDB ObjectId — 24 hex characters. */
export type ObjectId = string;

export const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export function isObjectId(value: unknown): value is ObjectId {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

/** Bilingual name — both halves are required on create. */
export type { LocalizedText };

/** Soft-delete lifecycle state. Not a presence indicator. */
export type EntityStatus = 'active' | 'inactive' | 'deleted';

/**
 * System fields on every ERP record. Read-only: the API strips them from write
 * payloads even when sent.
 */
export interface EntityMeta {
  _id: ObjectId;
  /** System records are locked server-side — no update, no delete. */
  isSystem?: boolean;
  createdBy?: ObjectId | null;
  updatedBy?: ObjectId | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Records with a soft-delete lifecycle — reachable via `GET /<module>/deleted`. */
export interface SoftDeletable extends EntityMeta {
  status?: EntityStatus;
  deletedAt?: string | null;
}

/**
 * A `/lookup` row: `_id` plus a label the server already localized from the
 * `x-lang` header.
 */
export interface LookupItem {
  _id: ObjectId;
  label: string;
  [key: string]: unknown;
}

/** An empty bilingual name, for form defaults. */
export function emptyLocalized(): LocalizedText {
  return { ar: '', en: '' };
}

/** System records are locked server-side; the UI renders them read-only. */
export function isLocked(row: EntityMeta | null | undefined): boolean {
  return !!row?.isSystem;
}

/**
 * One line of the audit trail: who did what, when, and what the values were
 * before and after.
 *
 * READ-ONLY — there is no write endpoint. Rows are produced by the server on
 * every create, update and delete in a module with auditing on, which is all of
 * HR.
 *
 * It lives in `core` rather than a feature folder because the trail spans every
 * module: an entity history tab belongs on an employee, a leave request and a
 * payroll period alike.
 */
export interface AuditLogRow {
  _id: ObjectId;
  action: string;
  /** The COLLECTION name — the same string a module's permission codes prefix. */
  module: string;
  entityId?: ObjectId | null;
  userId?: ObjectId | null;
  /** Resolved by the server, so the trail reads without a second lookup. */
  username?: string | null;
  /**
   * WHICH RECORD, by name — resolved server-side against the module's own
   * collection. Without it a row reads "somebody updated erp_employees
   * 6a95ea17…", which names nobody.
   */
  entityLabel?: string | null;
  entityCode?: string | null;
  /** False once the record is gone. The row stays: it is still evidence. */
  entityExists?: boolean;
  /**
   * WHAT CHANGED, computed server-side.
   *
   * Do not rebuild this from `oldData`/`newData`: the two are not symmetrical.
   * `oldData` is the whole previous document, populated relations and all, while
   * `newData` is only the patch — so unioning their keys yields a "change" for
   * every field of the old record and buries the one that moved.
   */
  changes?: AuditFieldChange[];
  /**
   * The stored payloads, kept for the detail view. The full previous state is
   * worth having in an investigation; it is just not what a list should show.
   */
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
  createdAt?: string;
}

/** One changed field, ready to render as `field: old → new`. */
export interface AuditFieldChange {
  field: string;
  from?: unknown;
  to?: unknown;
}

/**
 * A value as one line of text.
 *
 * Objects are JSON rather than `[object Object]`, because a populated reference
 * or a bilingual name is exactly the sort of value somebody opens the trail to
 * read. `undefined` and `null` become an em dash so a cleared field reads as
 * cleared rather than blank.
 */
/**
 * What the server sends instead of a value too big to print.
 *
 * A role edit moves four hundred permission codes; the change worth reading is
 * "42 → 45, three added", and the raw arrays stay in the entry's stored payload.
 */
export interface AuditValueSummary {
  summary: 'list' | 'object' | 'text';
  count: number;
  added?: number;
  removed?: number;
  preview?: string;
}

export function auditValue(value: unknown, lang: 'ar' | 'en' = 'ar'): string {
  if (value === null || value === undefined || value === '') return '—';

  if (typeof value === 'boolean') return value ? '✓' : '✗';

  if (typeof value === 'string') {
    // An ISO instant, which is what every date on these records is stored as.
    // Shown as a date — a raw `2026-08-31T23:50:36.942Z` in a diff is a string
    // nobody reads, and the time of day is on the row already.
    if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(value)) return value.slice(0, 10);
    // A bare ObjectId. The server resolves the record a row is ABOUT, but a
    // relation inside a payload is still an id, and 24 hex characters read as
    // noise — the field name already says which relation it is.
    if (/^[0-9a-f]{24}$/i.test(value)) return '…' + value.slice(-6);
    return value;
  }

  if (Array.isArray(value)) {
    return value.length ? value.map((item) => auditValue(item, lang)).join('، ') : '—';
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // A `{ ar, en }` name reads as its own text, not as JSON.
    const localized = record[lang] ?? record['ar'] ?? record['en'];
    if (typeof localized === 'string') return localized;
    // A populated relation carries its own name; show that rather than the doc.
    for (const key of ['name', 'code', 'username', 'label']) {
      const nested = record[key];
      if (typeof nested === 'string' && nested.trim()) return nested;
      if (nested && typeof nested === 'object') return auditValue(nested, lang);
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  return String(value);
}

// ----- notifications ----------------------------------------------------------

/**
 * How a notification is drawn, decided by the server that raised it.
 *
 * Presentation in a payload is normally a smell; here it is the alternative to a
 * `switch` in the client over a key list only the server knows, where every new
 * kind of event renders grey and iconless until somebody remembers to update it.
 *
 * `color` is the shared `Color` union — `primary`, `success`, `warning`,
 * `error`, `secondary`, `neutral` — so it goes straight onto a badge or an icon.
 */
export interface NotificationStyle {
  /** A name from the shared icon sprite. */
  icon: string;
  color: 'primary' | 'success' | 'warning' | 'error' | 'secondary' | 'neutral';
}

/**
 * One message addressed to the signed-in user.
 *
 * THE TEXT IS A KEY, NOT A SENTENCE. `key` names a translation and `params`
 * fills its placeholders, so a notification raised in August still reads in
 * whichever language its reader has chosen in December — a stored sentence would
 * be frozen in the language of whoever happened to trigger it.
 *
 * `module` and `entityId` are the same pair the audit trail uses, and `link` is
 * the route to open. The link is stored rather than derived because only the
 * raiser knows whether the destination is a list, a profile tab or a queue.
 */
/** What kind of thing a notification is. The first two are WORK. */
export type NotificationType =
  | 'action_required'
  | 'approval_required'
  | 'information'
  | 'warning'
  | 'error'
  | 'success'
  | 'system';

export type NotificationCategory =
  | 'production'
  | 'purchasing'
  | 'inventory'
  | 'quality'
  | 'sales'
  | 'accounting'
  | 'hr'
  | 'weighbridge'
  | 'maintenance'
  | 'devices'
  | 'system'
  | 'security';

export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';

/**
 * Where a notification is in its life.
 *
 * `read` and `acknowledged` are genuinely different facts: read means somebody
 * saw it, acknowledged means somebody says they dealt with it. `cancelled`
 * means the thing it asked for was resolved elsewhere — which is what stops an
 * inbox filling with invitations to do work that is already done.
 */
export type NotificationStatus =
  | 'unread'
  | 'read'
  | 'acknowledged'
  | 'expired'
  | 'cancelled';

export interface NotificationRow {
  _id: ObjectId;
  userId: ObjectId;

  /** The event that raised it. Absent on the few raised before the engine. */
  eventType?: string;
  key: string;
  /** The title's key. A two-line row reads far better than one long sentence. */
  titleKey?: string;
  params?: Record<string, unknown>;
  style: NotificationStyle;

  notificationType?: NotificationType;
  category?: NotificationCategory;
  priority?: NotificationPriority;
  notificationStatus?: NotificationStatus;

  /** Whether reading it is enough, or somebody must say they dealt with it. */
  requiresAcknowledgement?: boolean;
  acknowledgedAt?: string | null;

  module?: string | null;
  entityId?: ObjectId | null;
  link?: string | null;
  /** The action button's label key. Absent means the row offers no action. */
  actionKey?: string;

  isRead: boolean;
  readAt?: string | null;
  /**
   * When it stops being actionable — distinct from the row's own 60-day TTL,
   * which deletes it. This marks one irrelevant while it is still on screen.
   */
  expiresAt?: string | null;
  cancelReason?: string;

  /** How many times a throttled event folded into this row. */
  occurrenceCount?: number;
  lastOccurredAt?: string | null;

  createdAt?: string;
}

/**
 * The item a document line names, attached by a DETAIL read.
 *
 * ## Why it exists at all
 *
 * Every priced line in this ERP — an invoice, an order, a despatch, a receipt —
 * stores `itemId` and nothing else. No name, no code, no unit. So a document
 * fetched from the API could be rendered as a column of quantities against
 * blank descriptions, and nothing anywhere said so.
 *
 * The server attaches this on `GET /:id`, **beside** the untouched `itemId`
 * rather than populating over it: the edit forms read `String(line.itemId)`,
 * and an object there silently becomes `"[object Object]"` while compiling
 * perfectly.
 *
 * ## Absent on a LIST row
 *
 * Lists project fewer fields, deliberately — a page of fifty rows does not need
 * fifty item documents. A screen that reads `line.item` off a list row gets
 * `undefined` for ever and renders a dash where a description belongs. Fetch
 * the document by id before printing it.
 *
 * Deleted items are included: a despatch made two years ago still names what
 * left the warehouse.
 */
export interface LineItemRef {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  /** Populated. The unit printed beside a quantity. */
  baseUomId?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    symbol?: string;
  } | null;
}
