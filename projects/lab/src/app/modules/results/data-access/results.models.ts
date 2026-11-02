import { EntityMeta, LocalizedText, ObjectId } from '../../../core/models/lis.models';
import {
  AlertStatus,
  Gender,
  NotificationChannel,
  ResultFlag,
  ResultStatus,
  isAbnormalFlag,
  isCriticalFlag,
} from '../../../core/models/lis.enums';
import { ResultReferenceRange } from '../../reference-profiles/data-access/reference-profiles.models';
import { VisitRow } from '../../visits/data-access/visits.models';
import { TestParameter, TestSection } from '../../test-catalog/data-access/test-catalog.models';

export type { ResultReferenceRange };

// ----- the entry sheet --------------------------------------------------------

/** The interval resolved for THIS patient, with the population it belongs to. */
export interface SheetInterval extends ResultReferenceRange {
  profileName?: LocalizedText | null;
}

/** One column of the entry form: the composed parameter plus its interval. */
export interface SheetColumn extends TestParameter {
  /** Null when no configured interval covers this patient — never guessed. */
  interval: SheetInterval | null;
}

/**
 * One of the patient's earlier results for this analysis —
 * `GET /results/visit-items/:itemId/previous`. `values` is keyed by the
 * column's `_id` (the parameter link), holding only what was entered.
 */
export interface PreviousResult {
  date: string;
  visitCode?: string;
  values: Record<ObjectId, { value: string; flag: ResultFlag }>;
}

/**
 * `GET /results/visit-items/:itemId/sheet` — the form for one item, with every
 * interval already resolved server-side for this patient and this visit's
 * sample context. A preview: the save re-resolves and is what gets stored.
 */
export interface ResultSheet {
  visitItem: ObjectId;
  /** Who the intervals were chosen for — shown, because "normal" needs "for whom". */
  context: {
    gender?: 'male' | 'female' | null;
    ageDays?: number | null;
    pregnant?: boolean | null;
    trimester?: number | null;
  };
  parameters: SheetColumn[];
  /**
   * The test's section headings, in print order — each column names one by
   * `section`. Absent from an older API, which the form reads as no sections.
   */
  sections?: TestSection[];
  /**
   * Where this analysis's note STARTS — the test's own `reportComment`, TSH's
   * paragraph on what moves a TSH level. Only for a result being entered the
   * first time: an amendment keeps the note that was saved, including one the
   * technician deliberately cleared. Absent from an older API.
   */
  reportComment?: string;
}

/**
 * Results (API guide section 5.6) and the critical alerts they raise
 * (section 5.7).
 */

/** One measured parameter inside a result. */
export interface ResultItem {
  parameter: ObjectId | { _id: ObjectId; name: string; unit?: string | null };
  /** Always a STRING on the wire, for numeric and text parameters alike. */
  value: string;
  /** Set by the backend when `value` parsed as a number. */
  numericValue?: number | null;
  /**
   * Computed server-side against the interval that matched this patient and
   * this visit's sample context. Never sent by the client — a submitted flag is
   * ignored.
   */
  flag: ResultFlag;
  /**
   * A COPY of the interval the value was actually judged against, frozen at
   * evaluation time (API guide section 13).
   *
   * Show THIS, not the parameter's current configuration: if the lab later edits
   * the profile or its numbers, a report printed a year ago must still show the
   * interval the result was judged against.
   */
  referenceRange?: ResultReferenceRange | null;
  /**
   * The unit this ONE reading was typed in, when it is not the parameter's.
   * Absent: the parameter's unit.
   */
  unit?: string | null;
  /**
   * A line the laboratory configured for this exact answer ("Repeat testing
   * advised"), stored when the value was interpreted. The lab's own words —
   * never generated.
   */
  notes?: string | null;
  /**
   * The analyser's own flags on this reading (`H`, `W`, `*`…) as it sent them,
   * when an analyser entered it. Separate from `flag`, which is the LAB'S
   * judgement against its own interval.
   */
  instrumentFlags?: string[] | null;
}

/**
 * Who put the values in. An analyser is nobody: its result carries
 * `performedBy: null`, and this says which analyser it was.
 */
export interface ResultEntrySource {
  kind: 'manual' | 'instrument';
  instrument?: ObjectId | null;
  /** The analyser's name as it was when it sent the values. */
  instrumentName?: string | null;
  /** The analyser message the values came from. */
  message?: ObjectId | null;
}

/** The analyser's name when an analyser entered the values, else null. */
export function enteringInstrument(source: ResultEntrySource | null | undefined): string | null {
  if (source?.kind !== 'instrument') return null;
  return source.instrumentName?.trim() || '—';
}

/**
 * The analysis a result belongs to, as `GET /results` populates it
 * (`test: 'name code'`). One name — analyses carry no language pair.
 */
export interface ResultTestRef {
  _id: ObjectId;
  name: string;
  code: string;
}

/**
 * The patient a result belongs to, as `GET /results` populates it
 * (`patient: 'name code gender dateOfBirth'`). A person's name is ONE string.
 */
export interface ResultPatientRef {
  _id: ObjectId;
  name: string;
  code: string;
  gender?: Gender | null;
  /** ISO date. */
  dateOfBirth?: string | null;
}

/** Who entered or signed a result (`performedBy` / `verifiedBy`: `'username name'`). */
export interface ResultUserRef {
  _id: ObjectId;
  username: string;
  name?: LocalizedText | null;
}

/**
 * What the analysis as a whole said about the numbers, worked out from the
 * test's own rules when the result was VERIFIED and stored with it. Empty on a
 * result that has never been signed.
 */
export interface ResultInterpretation {
  title: string;
  text: string;
}

export interface ResultRow extends EntityMeta {
  /** The visit item it answers. A result carries NO visit id — only this. */
  visitItem: ObjectId;
  /** Populated by the list and by `GET /results/:id`; a bare id from a write. */
  test?: ObjectId | ResultTestRef | null;
  /** Populated by the list and by `GET /results/:id`; a bare id from a write. */
  patient?: ObjectId | ResultPatientRef | null;
  status: ResultStatus;
  items: ResultItem[];
  performedBy?: ObjectId | ResultUserRef | null;
  performedAt?: string | null;
  /** Typed by a person, or sent by an analyser — see `ResultEntrySource`. */
  entrySource?: ResultEntrySource | null;
  verifiedBy?: ObjectId | ResultUserRef | null;
  verifiedAt?: string | null;
  /** True once a result has been re-posted over an earlier one. */
  isAmended: boolean;
  amendmentReason?: string | null;
  notes?: string | null;
  /** Filled at verification; see `ResultInterpretation`. */
  interpretations?: ResultInterpretation[];
  /** Pictures attached to it — the handles, never the bytes. */
  images?: ResultImageRow[];
}

/** A picture attached to a result. The bytes come from the image endpoint. */
export interface ResultImageRow {
  _id: ObjectId;
  name: string;
  mimeType: string;
  size: number;
  caption?: string | null;
  order: number;
}

/**
 * `POST /results/visit-items/:itemId`. Posting again for an item that already
 * has a result AMENDS it (`isAmended: true`) and clears any prior
 * verification; amending an already-verified item is rejected with 400.
 */
export interface ResultPayload {
  /** At least one entry. */
  items: ResultPayloadItem[];
  notes?: string | null;
}

/**
 * One reading. `unit` and `referenceRange` are for THIS result alone — the
 * catalogue is untouched: the range replaces the resolved interval for the
 * reading (stored with `source: 'custom'`, keeping the resolved critical limits
 * unless a custom unit is sent too), and a custom unit with no custom range is
 * not judged at all. Never for a calculated column.
 */
export interface ResultPayloadItem {
  parameterId: ObjectId;
  value: string;
  unit?: string;
  referenceRange?: CustomRange;
}

/** A range typed at entry: at least one of the three, `normalFrom ≤ normalTo`. */
export interface CustomRange {
  normalFrom?: number;
  normalTo?: number;
  displayText?: string;
}

/**
 * `PATCH /results/:id/verify` — supervisor sign-off.
 *
 * `notes`, when sent, REPLACES the result's note — the one the report prints —
 * and a blank one is ignored rather than clearing it. The server's schema is
 * `z.string().optional()`, so `null` is refused: leave the field out instead.
 */
export interface VerifyPayload {
  notes?: string;
}

// ----- critical alerts --------------------------------------------------------

/**
 * The regulatory audit trail (CAP / ISO 15189): proof that the lab notified
 * someone about a life-threatening value — when, by whom, through which
 * channel.
 */
export interface CriticalAlertRow extends EntityMeta {
  result?: ObjectId | null;
  visitItem?: ObjectId | null;
  visit?: ObjectId | { _id: ObjectId; code: string } | null;
  patient?: ObjectId | { _id: ObjectId; name: string; code: string; phone?: string } | null;
  parameter?: ObjectId | { _id: ObjectId; name: string; unit?: string | null } | null;
  value?: string | null;
  flag?: ResultFlag | null;
  status: AlertStatus;
  channel?: NotificationChannel | null;
  receivedByName?: string | null;
  acknowledgedAt?: string | null;
  acknowledgedBy?: ObjectId | { _id: ObjectId; username: string } | null;
  notes?: string | null;
}

/** We reached someone — `receivedByName` records who took the call. */
export interface AcknowledgePayload {
  channel: NotificationChannel;
  receivedByName: string;
  notes?: string | null;
}

/** We tried and could not reach anyone — the note is required. */
export interface MarkFailedPayload {
  notes: string;
}

/** A result can only be signed off once something has been entered. */
export function canVerify(result: ResultRow | null | undefined): boolean {
  return !!result && result.status !== 'pending' && result.status !== 'verified';
}

/** The parameter id, whether the item embeds the record or just the id. */
export function resultParameterId(item: ResultItem): ObjectId {
  return typeof item.parameter === 'string' ? item.parameter : item.parameter._id;
}

// ----- reading a result row ----------------------------------------------------
//
// `test`, `patient`, `performedBy` and `verifiedBy` are `id | record` unions: the
// list and `GET /results/:id` populate them, a write answers with bare ids. A
// template cannot reach into a union, so these hand back the record or null.

export function resultTest(result: ResultRow | null | undefined): ResultTestRef | null {
  const value = result?.test;
  return value && typeof value !== 'string' ? value : null;
}

export function resultPatient(result: ResultRow | null | undefined): ResultPatientRef | null {
  const value = result?.patient;
  return value && typeof value !== 'string' ? value : null;
}

/** The id behind a reference, populated or not. */
export function resultRefId(value: ObjectId | { _id: ObjectId } | null | undefined): ObjectId | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** The populated user behind `performedBy` / `verifiedBy`, or null for a bare id. */
export function resultUser(
  value: ObjectId | ResultUserRef | null | undefined,
): ResultUserRef | null {
  return value && typeof value !== 'string' ? value : null;
}

/** Out-of-range readings, the critical ones counted apart — the flags are the server's. */
export interface ReadingCounts {
  /** Values that were entered at all. */
  total: number;
  /** `critical_low` / `critical_high`: an alert was raised for each. */
  critical: number;
  /** Out of range but not critical — `low`, `high`, `positive`. */
  abnormal: number;
}

/**
 * The same split `readingCounts()` makes for a visit item in the workspace,
 * over a result's own items — so a critical never hides inside "3 out of range".
 */
export function resultReadings(items: readonly ResultItem[] | null | undefined): ReadingCounts {
  const counts: ReadingCounts = { total: 0, critical: 0, abnormal: 0 };
  for (const item of items ?? []) {
    if (item.value === undefined || item.value === null || String(item.value).trim() === '') {
      continue;
    }
    counts.total++;
    if (isCriticalFlag(item.flag)) counts.critical++;
    else if (isAbnormalFlag(item.flag)) counts.abnormal++;
  }
  return counts;
}

/**
 * Whether a result can be signed WITHOUT opening it: entered, not yet signed,
 * at least one value, every value in range, and no picture attached.
 *
 * The queue offers a one-click sign-off only for these — the rule labs use for
 * auto-verification. A result with an out-of-range or critical value is signed
 * from its review, where the values are on screen; so is one carrying a
 * picture, which is signed together with the numbers and is only seen there.
 */
export function canQuickVerify(result: ResultRow | null | undefined): boolean {
  if (!canVerify(result)) return false;
  if (result!.images?.length) return false;
  const counts = resultReadings(result!.items);
  return counts.total > 0 && counts.critical === 0 && counts.abnormal === 0;
}

/**
 * An age as the unit it is read in: days for a newborn, months for an infant,
 * years from the first birthday — the thresholds the entry sheet uses for its
 * "judged for" line, so the two never disagree about a baby's age.
 *
 * The label comes from `lis.results.context.<unit>` with `{ n }`.
 */
export interface AgeParts {
  unit: 'years' | 'months' | 'days';
  n: number;
}

export function ageParts(ageDays: number | null | undefined): AgeParts | null {
  if (typeof ageDays !== 'number' || !Number.isFinite(ageDays) || ageDays < 0) return null;
  if (ageDays >= 365) return { unit: 'years', n: Math.floor(ageDays / 365.2425) };
  if (ageDays >= 31) return { unit: 'months', n: Math.floor(ageDays / 30.44) };
  return { unit: 'days', n: Math.floor(ageDays) };
}

/** Whole days from a date of birth to `at` (today by default), or null when unreadable. */
export function ageDaysOf(
  dateOfBirth: string | null | undefined,
  at: Date = new Date(),
): number | null {
  if (!dateOfBirth) return null;
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return null;
  const days = Math.floor((at.getTime() - born.getTime()) / 86_400_000);
  return days >= 0 ? days : null;
}

/**
 * The patient's earlier readings of one sheet column, newest first — only the
 * visits that entered it. `values` is keyed by the column's LINK id, which is
 * also what a result item's `parameter` names.
 */
export function previousReadings(
  previous: readonly PreviousResult[] | null | undefined,
  columnId: ObjectId,
): { date: string; visitCode?: string; value: string; flag: ResultFlag }[] {
  return (previous ?? []).flatMap((earlier) => {
    const reading = earlier.values?.[columnId];
    return reading ? [{ date: earlier.date, visitCode: earlier.visitCode, ...reading }] : [];
  });
}

/**
 * The alert's patient and parameter, when the list populated them. Both fields
 * are `id | record` unions, so a template cannot reach into them directly —
 * these mirror `visitPatient()` in the visits models.
 */
export function alertPatient(
  alert: CriticalAlertRow | null | undefined,
): { _id: ObjectId; name: string; code: string; phone?: string } | null {
  const value = alert?.patient;
  return value && typeof value !== 'string' ? value : null;
}

export function alertParameter(
  alert: CriticalAlertRow | null | undefined,
): { _id: ObjectId; name: string; unit?: string | null } | null {
  const value = alert?.parameter;
  return value && typeof value !== 'string' ? value : null;
}

/**
 * `PATCH /results/visits/:visitId/sample-context` — the visit's sample context,
 * corrected after its results exist.
 *
 * The same fields `PATCH /visits/:id` takes, sent to the results side because
 * changing them re-judges every result on the visit. `null` clears a field; a
 * field left out is left alone.
 */
export interface SampleContextPayload {
  pregnant?: boolean;
  pregnancyTrimester?: number | null;
  pregnancyWeeks?: number | null;
  menopausalStatus?: string | null;
  cyclePhase?: string | null;
}

/** What the correction did: the visit as it now stands, and how many results were judged again. */
export interface SampleContextChange {
  visit: VisitRow;
  rejudged: number;
}
