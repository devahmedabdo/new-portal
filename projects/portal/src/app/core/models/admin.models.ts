import { LocalizedText } from '@space/core-translate';

/**
 * Types shared by every portal module — the record metadata the admin API
 * puts on every document, plus the lookup row shape.
 *
 * The admin API repeats the same conventions as the tenant API: success
 * responses are unwrapped (a list is `{ data, pagination }`, a single record is
 * the record itself), and errors are wrapped and unwrapped again by
 * `error.interceptor.ts`.
 */

/** MongoDB ObjectId — 24 hex characters. */
export type ObjectId = string;

export const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export function isObjectId(value: unknown): value is ObjectId {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

/** Bilingual name — both languages are required on create. */
export type { LocalizedText };

/** Soft-delete lifecycle state. */
export type EntityStatus = 'active' | 'inactive' | 'deleted';

/**
 * System fields on every admin-API record. Read-only: the API strips them from
 * write payloads even when sent.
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
 * `x-lang` header, with the configured `meta_fields` spread at the top level.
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
