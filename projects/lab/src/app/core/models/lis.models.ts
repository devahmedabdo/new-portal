import { LocalizedText } from '@space/core-translate';

/**
 * Types shared by every Space LIS module — the record metadata every entity
 * carries, the lookup row shape, and the bulk payloads.
 *
 * See the API guide section 1 (Conventions).
 */

/** MongoDB ObjectId — 24 hex characters. */
export type ObjectId = string;

export const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export function isObjectId(value: unknown): value is ObjectId {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

/** Bilingual name — both languages are required on create. */
export type { LocalizedText };

/** Soft-delete state carried by deletable entities. */
export type EntityStatus = 'active' | 'inactive' | 'deleted';

/** The user stamp embedded in `createdBy` / `updatedBy`. */
export interface UserStamp {
  _id: ObjectId;
  username: string;
  name?: LocalizedText;
}

/**
 * System fields on most records. Read-only — the API strips them from write
 * payloads even when sent.
 *
 * `status` is deliberately NOT here: on soft-deletable catalogue entities it
 * is the lifecycle state, but on transactional records (invoices, results,
 * alerts) `status` is the domain state instead. Catalogue entities extend
 * `SoftDeletable` to add the lifecycle field.
 */
export interface EntityMeta {
  _id: ObjectId;
  // No `tenantId`: the lab API never sends it — every query is scoped by the
  // token's laboratory, and nothing here needs to read it off a record.
  branchIds?: ObjectId[];
  /** System records cannot be edited or deleted. */
  isSystem?: boolean;
  createdBy?: UserStamp | null;
  updatedBy?: UserStamp | null;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Entities with a soft-delete lifecycle. Deleted rows are hidden from normal
 * lists and reachable through `GET /<module>/deleted`.
 */
export interface SoftDeletable extends EntityMeta {
  status?: EntityStatus;
}

/**
 * A lookup row: `_id` plus a pre-localized `label`, with module-specific
 * metadata spread at the top level rather than nested under a `meta` key.
 */
export interface LookupItem {
  _id: ObjectId;
  label: string;
  [key: string]: unknown;
}

/** Raw LIS list envelope, before `normalizeList` folds it into `Paginated`. */
export interface LisListResponse<T> {
  data: T[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

/** Bulk write payloads shared by the users and roles modules. */
export interface BulkIds {
  ids: ObjectId[];
}

export interface BulkPatch<T> {
  ids: ObjectId[];
  data: Partial<T>;
}

/** A bulk create is queued, not immediate — the response identifies the job. */
export interface BulkJobAccepted {
  importJobId: string;
  jobId: string;
}

/** An empty bilingual name, for form defaults. */
export function emptyLocalized(): LocalizedText {
  return { ar: '', en: '' };
}
