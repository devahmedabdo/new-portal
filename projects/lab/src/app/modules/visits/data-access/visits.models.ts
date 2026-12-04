import { ClinicalAnswer, TubeCode } from '@lab-shared/catalogue';

import { EntityMeta, LocalizedText, ObjectId, UserStamp } from '../../../core/models/lis.models';
import type { CultureLogEntry, ResultCulture } from '../../microbiology/data-access/microbiology.models';
import {
  CyclePhase,
  DiscountType,
  Gender,
  MenopausalStatus,
  ResultFlag,
  ResultStatus,
  SampleType,
  Trimester,
  VisitItemStatus,
  VisitPriority,
  VisitStatus,
} from '../../../core/models/lis.enums';
import { InvoiceTaxMode, InvoiceTaxRow, TaxKind } from '../../accounting/data-access/accounting.models';
import { PatientRow } from '../../patients/data-access/patients.models';
import { ResultReferenceRange } from '../../reference-profiles/data-access/reference-profiles.models';
import type { ResultEntrySource } from '../../results/data-access/results.models';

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
 *
 * The server refuses what cannot describe the patient: pregnancy, cycle phase or
 * menopausal status for a man, and cycle phase or menopausal status beside a
 * pregnancy — each a 422 at the field.
 */
export interface VisitSampleContext {
  pregnant?: boolean;
  /** 1, 2 or 3 — chosen at reception, while `pregnant`. */
  pregnancyTrimester?: Trimester | null;
  /**
   * Completed weeks, as visits recorded them before reception chose the
   * trimester. Shown on such a visit; never sent from this app.
   */
  pregnancyWeeks?: number | null;
  menopausalStatus?: MenopausalStatus | null;
  cyclePhase?: CyclePhase | null;

  /**
   * What reception answered to the clinical questions the visit's tests ask —
   * sent whole. It replaces the two flags below, which the server now sets
   * from it; a visit recorded before the questions has only the flags.
   */
  clinicalAnswers?: ClinicalAnswer[];
  fasting?: boolean;
  onBloodThinners?: boolean;
  homeCollection?: boolean;
}

/** The doctor a visit names, as the API populates it. */
export interface VisitDoctor {
  _id: ObjectId;
  name: string;
  specialty?: string | null;
}

/**
 * How a visit names its doctor when saved: the id of one picked from the list,
 * or a typed name the server matches — trimmed, spaces collapsed, case ignored —
 * and registers when no doctor has it.
 */
export type VisitDoctorRef = ObjectId | { name: string };

/** The doctor field's value: its text, and the id when it was picked (`sa-autocomplete`). */
export interface DoctorFieldValue {
  _id: ObjectId | null;
  label: string;
}

export interface VisitRow extends EntityMeta, VisitSampleContext {
  code: string;
  patient: ObjectId | PatientRow;
  /** Derived from the items — never set directly. */
  status: VisitStatus;
  priority: VisitPriority;
  priceList?: ObjectId | null;
  insuranceCompany?: ObjectId | { _id: ObjectId; name: string } | null;
  doctor?: ObjectId | VisitDoctor | null;
  /** Free text from before the doctors list — what to show while `doctor` is absent. */
  referringDoctor?: LocalizedText | null;
  branch?: ObjectId | { _id: ObjectId; name: LocalizedText } | null;
  /** Populated by the visit repository — `{ _id, code, status, total, remainingAmount }`. */
  invoice?:
    | ObjectId
    | { _id: ObjectId; code?: string; status?: string; total?: number; remainingAmount?: number }
    | null;
  notes?: string | null;
  /**
   * Set together with `status: 'cancelled'` by `PATCH /visits/:id/cancel` —
   * the one status the items never derive. `cancelledBy` arrives populated.
   */
  cancelledAt?: string | null;
  cancelledBy?: ObjectId | UserStamp | null;
  cancelReason?: string | null;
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
  /** Of `tests`, the ones whose sample is not drawn now — see `VisitItem.collectLater`. */
  collectLater?: ObjectId[];
  priority?: VisitPriority;
  /** Defaults to the default price list when omitted. */
  priceList?: ObjectId | null;
  insuranceCompany?: ObjectId | null;
  doctor?: VisitDoctorRef;
  branch?: ObjectId | null;
  notes?: string | null;
}

/**
 * `POST /visits/quote` — what a basket would cost, before the visit exists.
 * The same three fields the price depends on; nothing is written.
 */
export interface VisitQuotePayload {
  tests: ObjectId[];
  priceList?: ObjectId | null;
  insuranceCompany?: ObjectId | null;
  /** The discount the account panel is typing — applied after the save, quoted before it. */
  discountType?: DiscountType;
  discountValue?: number;
}

/** One quoted line: the test as the catalogue names it, at the price it would be billed. */
export interface VisitQuoteLine {
  test: { _id: ObjectId; name: LocalizedText; code: string } | ObjectId;
  price: number;
  /** The tax the test resolves to (6.6); `0` and `null` while the lab has tax off. */
  taxCode?: ObjectId | null;
  taxRate?: number;
  taxKind?: TaxKind | null;
  taxAmount?: number;
  grossAmount?: number;
}

/**
 * The figures the invoice will carry, as the server computes them: the list's
 * rate per test, the tax each resolves to, the insurance company's share of
 * the full value, and what is left for the patient — after the discount, when
 * the payload named one.
 */
export interface VisitQuote {
  priceList: ObjectId | null;
  taxMode?: InvoiceTaxMode;
  items: VisitQuoteLine[];
  subtotal: number;
  discountAmount?: number;
  netAmount?: number;
  taxAmount?: number;
  /** What the invoice will bill: net + tax. */
  total?: number;
  taxBreakdown?: InvoiceTaxRow[];
  insuranceCoverage: number;
  patientShare: number;
}

/** The test reference embedded in a visit item. */
export interface VisitItemTest {
  _id: ObjectId;
  name: string;
  code: string;
  /** What the tube label calls it — CBC, CR, FBS; absent or empty where the lab set none. */
  shortName?: string;
  sampleType: SampleType;
  /**
   * The tubes the test can be run from. Tests drawn into one tube share a label
   * (`sampleGroups`); a test that names several shares whichever tube the visit
   * is already drawing.
   */
  tubes?: TubeCode[];
  /** Hours. */
  turnaroundTime: number;
  /**
   * The section it is run in — `GET /visits/:id/items` names it (2026-12-02);
   * null where it has none. `parent` is its main section, which a laboratory
   * drawing one tube per section groups by (2026-12-03).
   */
  category?: { _id: ObjectId; name: string; parent?: ObjectId | null } | ObjectId | null;
}

/**
 * `POST /visits/:id/collect` — a visit's tubes drawn together, each with its own
 * sample ID, `<visit code>-<n>`. `items` left out collects every pending test; an
 * item already collected is skipped.
 */
export interface CollectVisitPayload {
  items?: ObjectId[];
  /**
   * The tubes as the dialog drew them; their items count as named. `join` puts a
   * tube's tests in one already drawn on the visit, by its sample ID — a test
   * added to the visit and run from the serum already taken.
   */
  tubes?: { items: ObjectId[]; join?: string }[];
  notes?: string;
}

export interface VisitItemSample {
  collectedAt?: string | null;
  /** Who drew it — populated by `GET /visits/:id/items`. */
  collectedBy?: ObjectId | UserStamp | null;
  /**
   * The TUBE's sample ID, `<visit code>-<n>` — every tube drawn has its own. A visit
   * collected before 2026-12-02 carries the visit's code on every tube.
   */
  barcode?: string | null;
  /** The tube it was drawn into; null when its tests name none. Absent before tube IDs. */
  tube?: string | null;
  notes?: string | null;
}

/** The result summary embedded in a visit item. */
export interface VisitItemResult {
  _id?: ObjectId;
  status: ResultStatus;
  verifiedAt?: string | null;
  /**
   * The note saved with the result — what the report prints under the analysis.
   * An amendment reopens on it, including one the technician cleared on
   * purpose, rather than going back to the analysis's default.
   */
  notes?: string | null;
  /**
   * Pictures attached to this result — a urine sediment photograph, an
   * analyser histogram. Only the handle and the caption; the bytes come from
   * the image endpoint, and the REPORT carries them embedded.
   */
  images?: {
    _id: ObjectId;
    name: string;
    mimeType: string;
    size: number;
    caption?: string | null;
    order: number;
  }[];
  items?: {
    parameter: ObjectId;
    value: string;
    numericValue?: number;
    flag: ResultFlag;
    /** The interval this value was judged against, frozen at evaluation time. */
    referenceRange?: ResultReferenceRange | null;
    /** Typed at entry for this result alone; absent → the parameter's unit. */
    unit?: string | null;
    /** The analyser's own flags, when an analyser entered it. */
    instrumentFlags?: string[] | null;
  }[];
  /** Typed by a person, or sent by an analyser — which one. */
  entrySource?: ResultEntrySource | null;
  performedAt?: string | null;
  /** A culture's growth and sensitivities, on an analysis that is a culture. */
  culture?: ResultCulture | null;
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
  /**
   * Its sample was not drawn when the visit was saved — a lipid profile for a
   * patient who has eaten, who comes back. Means something while `pending`: it
   * takes no result until it is collected (the server refuses one from a
   * person), and a laboratory that collects on save leaves it out. Cleared when
   * it is collected.
   */
  collectLater?: boolean;
  /**
   * Samples turned away, oldest first — a rejection sends the item back to
   * `pending`, to be drawn again, and is kept here to say why.
   */
  rejections?: SampleRejection[];
  /** A culture's readings on the bench, oldest first — before its result is entered. */
  cultureLog?: CultureLogEntry[];
}

/** Why a drawn sample could not be used — the server's `SampleRejectionReason`. */
export const SAMPLE_REJECTION_REASONS = [
  'hemolyzed',
  'clotted',
  'insufficient',
  'wrong_container',
  'mislabeled',
  'lipemic',
  'contaminated',
  'delayed',
  'other',
] as const;
export type SampleRejectionReason = (typeof SAMPLE_REJECTION_REASONS)[number];

/** One sample turned away. `rejectedBy` arrives populated. */
export interface SampleRejection {
  reason: SampleRejectionReason;
  note?: string | null;
  rejectedAt: string;
  rejectedBy?: ObjectId | UserStamp | null;
  collectedAt?: string | null;
  barcode?: string | null;
}

/** `POST /visits/:id/reject-samples` — `other` says what in `note`. */
export interface RejectSamplesPayload {
  items: ObjectId[];
  reason: SampleRejectionReason;
  note?: string;
}

/**
 * Whether this test's sample can be turned away: drawn, and nothing read from
 * it yet — the server's rule. A result entered on a sample is corrected by
 * amending it, not by pretending the sample never came.
 */
export function canRejectSample(item: VisitItem): boolean {
  return (item.status === 'sample_collected' || item.status === 'in_progress') && !item.result;
}

/** The latest rejection of a test now waiting for its sample again, or null. */
export function awaitingRecollection(item: VisitItem): SampleRejection | null {
  if (item.status !== 'pending') return null;
  return item.rejections?.at(-1) ?? null;
}

/** `PATCH /visits/items/:itemId/collect` — only valid while `pending`. */
export interface CollectSamplePayload {
  barcode: string;
  notes?: string | null;
}

/**
 * `POST /visits/:id/items` — more tests on an existing visit. Priced and
 * invoiced server-side; a test already on the visit is refused with 422.
 */
export interface AddVisitTestsPayload {
  tests: ObjectId[];
  /** Of `tests`, the ones whose sample is not drawn now — see `VisitItem.collectLater`. */
  collectLater?: ObjectId[];
}

/**
 * `PATCH /visits/:id` — what a visit may still change once it exists.
 *
 * A field left out is left alone; `null` clears one. The patient, the tests,
 * the price list, the insurance and the branch are not here: the results were
 * judged against the patient, the invoice was priced by the rest. Once any
 * result is entered, a CHANGE to the sample context is refused (422 at the field).
 */
export interface VisitUpdatePayload extends VisitSampleContext {
  priority?: VisitPriority;
  doctor?: VisitDoctorRef | null;
  notes?: string | null;
}

/** Cancelled — kept on record, and nothing more is done on it. */
export function isVisitCancelled(visit: Pick<VisitRow, 'status'> | null): boolean {
  return (visit?.status as string) === 'cancelled';
}

/**
 * Whether to offer cancelling the visit: not already cancelled, and no result
 * entered on any test (the lab did the work). The server holds the same line,
 * and also refuses while its invoice holds payments — cancelled one by one
 * first, which the confirm dialog says when it comes to that.
 */
export function canCancelVisit(visit: VisitRow | null, items: readonly VisitItem[]): boolean {
  return !!visit && !isVisitCancelled(visit) && !hasEnteredResults(items);
}

/** Tests can be added to any visit that has not been cancelled. */
export function canAddTests(visit: VisitRow | null): boolean {
  return !!visit && (visit.status as string) !== 'cancelled';
}

/** A visit can be edited until it is cancelled. */
export function canEditVisit(visit: VisitRow | null): boolean {
  return canAddTests(visit);
}

/**
 * A test comes off a visit while nothing has been READ from it — no result —
 * and never the last one. The server holds the same line, and also refuses when
 * the patient has paid more than the visit would then cost.
 *
 * A collected sample is deliberately NOT a bar. One tube serves several
 * analyses, so drawing it says nothing about whether this particular test was
 * wanted, and a test added by mistake used to become unremovable the moment the
 * phlebotomist pressed Collect. The sample stays drawn; only the test leaves.
 */
export function canRemoveTest(item: VisitItem, items: readonly VisitItem[]): boolean {
  return !item.result && item.status !== 'verified' && items.length > 1;
}

/**
 * Whether any result has been entered on the visit. From then on its sample
 * context is locked: those results were flagged against the interval it chose.
 */
export function hasEnteredResults(items: readonly VisitItem[]): boolean {
  return items.some(
    (item) => item.status === 'resulted' || item.status === 'verified' || !!item.result,
  );
}

/** The doctor field's value for a loaded visit: its listed doctor, or an older visit's free text. */
export function doctorValue(visit: VisitRow | null): DoctorFieldValue | null {
  const doctor = visit?.doctor;
  if (doctor && typeof doctor !== 'string') return { _id: doctor._id, label: doctor.name };
  const legacy = visit?.referringDoctor;
  const text = legacy?.ar?.trim() || legacy?.en?.trim() || '';
  return text ? { _id: null, label: text } : null;
}

/** What the doctor field sends: the picked id, the typed name, or null when it is empty. */
export function doctorRef(value: DoctorFieldValue | null | undefined): VisitDoctorRef | null {
  if (value?._id) return value._id;
  const name = value?.label?.trim();
  return name ? { name } : null;
}

/** The same doctor field value — so an unchanged field is not sent back. */
export function sameDoctor(
  a: DoctorFieldValue | null | undefined,
  b: DoctorFieldValue | null | undefined,
): boolean {
  return (a?._id ?? null) === (b?._id ?? null) && (a?.label?.trim() ?? '') === (b?.label?.trim() ?? '');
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

/** One step of a visit's history (`GET /visits/:id/history`). */
export type VisitEventKind =
  | 'registered'
  | 'collected'
  | 'rejected'
  | 'cultureReading'
  | 'resultEntered'
  | 'resultApproved'
  | 'paid'
  | 'paymentCancelled'
  | 'whatsappSent'
  | 'cancelled';

export interface VisitEvent {
  kind: VisitEventKind;
  at: string;
  /** Who did it; null when nobody did (an analyser) or nobody was recorded. */
  by: { _id: ObjectId; name?: LocalizedText | string | null; username?: string | null } | null;
  /** The tests it touched, by name. */
  tests?: (LocalizedText | string | null)[];
  /**
   * What else says what happened: `reason`/`note` (a rejection, a cancel, an
   * amendment), `amount`/`method` (a payment), `analyser`/`amended`, `stage`
   * (a culture), `phone`/`status` (WhatsApp).
   */
  detail?: Record<string, unknown>;
}

export interface VisitHistory {
  visit: { _id: ObjectId; code: string; status: VisitStatus };
  events: VisitEvent[];
}

/** A sample can only be collected once, while the item is still `pending`. */
export function canCollect(item: VisitItem): boolean {
  return item.status === 'pending';
}

/** Held for later: still waiting for the sample reception said would come. */
export function isHeldForLater(item: VisitItem): boolean {
  return item.status === 'pending' && !!item.collectLater;
}

/** Results can be entered once the sample exists and before sign-off. */
export function canEnterResult(item: VisitItem): boolean {
  return item.status !== 'pending' && item.status !== 'verified';
}
