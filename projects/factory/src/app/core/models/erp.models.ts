import { LocalizedText } from '@space-core-translate';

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
