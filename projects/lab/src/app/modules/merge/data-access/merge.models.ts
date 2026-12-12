import { Localized } from '@space/core-translate';

import { Gender } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';

/**
 * Merging duplicate patients and doctors — the lab API's `/merge`. See the
 * backend's `modules/labs/merge/FRONTEND.md`.
 *
 * The list is a SUGGESTION (names that fold alike); a merge is only ever what a
 * person picked: the record kept, and each record they know is the same.
 */
export type MergeKind = 'patients' | 'doctors';

/** A group of live records whose names fold alike — `GET /merge/<kind>/duplicates`. */
export interface DuplicateGroup {
  /** The folded name (with `|<date>` when grouped by birth too). */
  key: string;
  /** The spelling most of its records use. */
  name: string;
  /** Distinct spellings, up to five. */
  names: string[];
  count: number;
  /** Up to 101 — what one review takes. */
  ids: ObjectId[];
  firstAt: string | null;
  lastAt: string | null;
  // Patients only.
  /** Both sexes → certainly not all one person. */
  genders?: Gender[];
  /** How many different dates of birth the group holds. */
  births?: number;
  birth?: string | null;
  codes?: string[];
  // Doctors only.
  specialties?: string[];
}

/** What a record holds that a merge would move: collection → rows. */
export type MergeHolds = Record<string, number | undefined>;

interface ReviewRecordBase {
  _id: ObjectId;
  name: string;
  status: string;
  createdAt: string;
  /** Came from the laboratory's old system (`data-restore`). */
  restored: boolean;
  holds: MergeHolds;
  firstVisitAt: string | null;
  lastVisitAt: string | null;
}

export interface PatientReviewRecord extends ReviewRecordBase {
  code: string;
  gender: Gender;
  dateOfBirth: string | null;
  phone?: string | null;
  nationalId?: string | null;
  bloodGroup?: string | null;
  insuranceCompany: { _id: ObjectId; name: string | null } | null;
  insuranceCardNumber?: string | null;
  notes?: string | null;
}

export interface DoctorReviewRecord extends ReviewRecordBase {
  specialty?: string | null;
  phone?: string | null;
  notes?: string | null;
  commissionEnabled: boolean;
  commissionRate: number;
}

export type ReviewRecord = PatientReviewRecord | DoctorReviewRecord;

/** `GET /merge/<kind>/review?ids=` — in the order asked; `missing` are not live records any more. */
export interface MergeReview<R extends ReviewRecord = ReviewRecord> {
  records: R[];
  missing: ObjectId[];
}

/** `POST /merge/<kind>` — `profile` holds only the fields that change on the record kept; `null` clears one. */
export interface MergeRequest {
  keep: ObjectId;
  merge: ObjectId[];
  profile?: Record<string, unknown>;
}

export interface MergeResult {
  kept: { _id: ObjectId; name: string; code: string | null };
  merged: number;
  moved: MergeHolds;
  history: ObjectId;
}

/** `GET /merge/<kind>/history` — newest first. */
export interface MergeHistoryRow {
  _id: ObjectId;
  kind: 'patient' | 'doctor';
  kept: { _id: ObjectId; name: string; code?: string };
  /** The kept record's fields the merge changed, as they were. */
  before: Record<string, unknown>;
  merged: { _id: ObjectId; name: string; code?: string; snapshot: Record<string, unknown> }[];
  moved: MergeHolds;
  by: { _id: ObjectId; name: Localized | string | null; username: string | null } | null;
  createdAt: string;
}

/** The collections a merge moves, in the order a summary lists them. */
export const HOLDS_ORDER: Record<MergeKind, readonly string[]> = {
  patients: ['visits', 'results', 'invoices', 'insurance_claims', 'critical_value_alerts', 'lab_whatsapp_messages'],
  doctors: ['visits', 'expenses'],
};

/** The most records one merge folds (the server's `MAX_MERGED`). */
export const MAX_MERGED = 100;

/** The list's filters a merge of the whole list takes: search, sex, same birth, smallest group. */
export interface MergeAllFilters {
  search?: string;
  gender?: string;
  birth?: string;
  min?: number;
}

/** `GET /merge/<kind>/all/preview` — what merging the whole list would do. */
export interface MergeAllPreview {
  /** Names (groups) to merge. */
  groups: number;
  /** Files in them. */
  files: number;
  /** Files folded away: one stays per name. */
  merged: number;
  /** Names whose files are of both sexes (patients) — each takes the sex with the most visits. */
  mixedSex: number;
}

export type MergeJobState = 'running' | 'done' | 'failed' | 'interrupted';

/** `POST /merge/<kind>/all`, `GET /merge/<kind>/all/latest` — a merge of the whole list, as it goes. */
export interface MergeJob {
  _id: ObjectId;
  kind: 'patient' | 'doctor';
  filters: MergeAllFilters;
  state: MergeJobState;
  total: number;
  done: number;
  merged: number;
  skipped: number;
  failed: number;
  errors: string[];
  createdAt: string;
  finishedAt?: string | null;
}
