import type { LocalizedText, ObjectId } from '@lab-shared/models';

/**
 * Types shared by every Space LIS module — the record metadata every entity
 * carries, the lookup row shape, and the bulk payloads.
 *
 * See the API guide section 1 (Conventions).
 *
 * The record basics (`ObjectId`, `EntityMeta`, `SoftDeletable`…) are the
 * laboratory's, shared with the portal, and declared once in
 * `@lab-shared/models`; this file re-exports them so every module keeps
 * importing from here.
 */
export {
  OBJECT_ID_PATTERN,
  isObjectId,
  type EntityMeta,
  type EntityStatus,
  type LocalizedText,
  type ObjectId,
  type SoftDeletable,
  type UserStamp,
} from '@lab-shared/models';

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
