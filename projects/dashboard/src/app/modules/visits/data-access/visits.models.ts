import { EntityMeta, LocalizedText, ObjectId } from '../../../core/models/lis.models';
import {
  CyclePhase,
  Gender,
  MenopausalStatus,
  ResultFlag,
  ResultStatus,
  SampleType,
  VisitItemStatus,
  VisitPriority,
  VisitStatus,
} from '../../../core/models/lis.enums';
import { PatientRow } from '../../patients/data-access/patients.models';
import { ResultReferenceRange } from '../../reference-profiles/data-access/reference-profiles.models';

/**
 * Visits and visit items (API guide section 5.5).
 *
 * Creating a visit is the main transaction: it generates the visit code,
 * creates one visit item per requested test at the current price list rate,
 * and issues an invoice with insurance coverage already applied.
 */

/**
 * The state of the patient AT SAMPLING. Captured per visit rather than on the
 * patient because it changes: a pregnancy ends, a cycle phase moves on, a date
 * of birth does not.
 *
 * The first group decides WHICH population's reference interval applies, so it
 * drives every flag downstream (API guide section 13). The second is clinical
 * context that is recorded but never used to pick an interval.
 */
export interface VisitSampleContext {
  pregnant?: boolean;
  /** Completed weeks. The TRIMESTER is derived server-side — never send it. */
  pregnancyWeeks?: number | null;
  menopausalStatus?: MenopausalStatus | null;
  cyclePhase?: CyclePhase | null;

  fasting?: boolean;
  onBloodThinners?: boolean;
  homeCollection?: boolean;
}

export interface VisitRow extends EntityMeta, VisitSampleContext {
  code: string;
  patient: ObjectId | PatientRow;
  /** Derived from the items — never set directly. */
  status: VisitStatus;
  priority: VisitPriority;
  priceList?: ObjectId | null;
  insuranceCompany?: ObjectId | { _id: ObjectId; name: string } | null;
  referringDoctor?: LocalizedText | null;
  branch?: ObjectId | { _id: ObjectId; name: LocalizedText } | null;
  invoice?: ObjectId | null;
  notes?: string | null;
}

/**
 * A brand-new patient supplied inline with the visit, created in the SAME
 * transaction — so a rejected visit never leaves an orphaned patient behind.
 * `code` is absent on purpose: the backend generates it and refuses a
 * client-supplied one. `phone` is optional here, unlike `POST /patients`.
 */
export interface InlinePatient {
  /** A plain string — see `PatientRow.name`. */
  name: string;
  gender: Gender;
  /** ISO date. */
  dateOfBirth: string;
  phone?: string;
  nationalId?: string;
}

export interface VisitPayload extends VisitSampleContext {
  /** Either an existing patient id, or the fields to create one inline. */
  patient: ObjectId | InlinePatient;
  /** At least one test definition id. */
  tests: ObjectId[];
  priority?: VisitPriority;
  /** Defaults to the default price list when omitted. */
  priceList?: ObjectId | null;
  insuranceCompany?: ObjectId | null;
  referringDoctor?: LocalizedText | null;
  branch?: ObjectId | null;
  notes?: string | null;
}

/** The test reference embedded in a visit item. */
export interface VisitItemTest {
  _id: ObjectId;
  name: LocalizedText;
  code: string;
  sampleType: SampleType;
  /** Hours. */
  turnaroundTime: number;
}

export interface VisitItemSample {
  collectedAt?: string | null;
  barcode?: string | null;
  notes?: string | null;
}

/** The result summary embedded in a visit item. */
export interface VisitItemResult {
  _id?: ObjectId;
  status: ResultStatus;
  verifiedAt?: string | null;
  items?: {
    parameter: ObjectId;
    value: string;
    numericValue?: number;
    flag: ResultFlag;
    /** The interval this value was judged against, frozen at evaluation time. */
    referenceRange?: ResultReferenceRange | null;
  }[];
}

/**
 * The per-test row the lab actually works on — this is the id used for sample
 * collection and result entry, NOT the visit id.
 */
export interface VisitItem {
  _id: ObjectId;
  visit: ObjectId;
  test: VisitItemTest;
  status: VisitItemStatus;
  price: number;
  sample?: VisitItemSample | null;
  result?: VisitItemResult | null;
}

/** `PATCH /visits/items/:itemId/collect` — only valid while `pending`. */
export interface CollectSamplePayload {
  barcode: string;
  notes?: string | null;
}

/** The patient id, whether the row embeds the record or just the id. */
export function visitPatientId(visit: VisitRow | null): ObjectId | null {
  const value = visit?.patient;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** The embedded patient record, when the list populated it. */
export function visitPatient(visit: VisitRow | null): PatientRow | null {
  const value = visit?.patient;
  return value && typeof value !== 'string' ? value : null;
}

/**
 * Visit status is DERIVED from its items — the same rule the backend applies,
 * mirrored here so an optimistic UI update matches what the next fetch returns.
 */
export function deriveVisitStatus(items: readonly VisitItem[]): VisitStatus {
  if (items.length === 0) return 'pending';
  if (items.every((item) => item.status === 'verified')) return 'completed';
  if (items.some((item) => item.status === 'in_progress' || item.status === 'resulted')) {
    return 'in_progress';
  }
  if (items.some((item) => item.status === 'sample_collected')) return 'sample_collected';
  return 'pending';
}

/** A sample can only be collected once, while the item is still `pending`. */
export function canCollect(item: VisitItem): boolean {
  return item.status === 'pending';
}

/** Results can be entered once the sample exists and before sign-off. */
export function canEnterResult(item: VisitItem): boolean {
  return item.status !== 'pending' && item.status !== 'verified';
}
