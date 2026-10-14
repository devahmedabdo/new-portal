import { referenceInline } from '@space/lab-reports';

import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';
import {
  AgeUnit,
  CyclePhase,
  MenopausalStatus,
  ProfileGender,
  ReferenceSource,
  Trimester,
} from '../../../core/models/lis.enums';

/**
 * Reference profiles (API guide section 13) — the mechanism behind result flags.
 *
 * The feature has two halves, and keeping them apart is the whole idea:
 *
 *  - a PROFILE answers *who* an interval applies to. It holds conditions and
 *    never any numbers, so `Female 12–18` is written once and reused by HGB,
 *    WBC, TSH and everything else.
 *  - a PARAMETER REFERENCE holds the numbers for one parameter under one
 *    profile.
 *
 * No medical values ship with the system — every number is configuration the
 * laboratory enters.
 */

/** An age band. The unit is required: `{ from: 5 }` alone is a 422. */
export interface AgeCondition {
  from?: number;
  to?: number;
  unit: AgeUnit;
}

/**
 * Every condition is optional, and an omitted condition DOES NOT CONSTRAIN —
 * that is how a generic profile becomes the fallback for a specific one.
 *
 * Note what is deliberately absent: fasting, medication, blood thinners. Those
 * affect a value or its interpretation but do not define the population an
 * interval was established for, so they belong on the visit instead.
 */
export interface ReferenceConditions {
  gender?: ProfileGender;
  age?: AgeCondition;
  pregnant?: boolean;
  trimester?: Trimester;
  menopausalStatus?: MenopausalStatus;
  cyclePhase?: CyclePhase;
}

export interface ReferenceProfileRow extends SoftDeletable {
  name: LocalizedText;
  /** Optional, uppercased, unique per tenant. */
  code?: string | null;
  conditions: ReferenceConditions;
  description?: string | null;
  isActive: boolean;
}

export interface ReferenceProfilePayload {
  name: LocalizedText;
  code?: string;
  conditions: ReferenceConditions;
  description?: string;
}

/**
 * The laboratory values for one parameter under one profile. Upserted by
 * profile: sending the same `profile` again replaces that row's numbers.
 */
export interface ParameterReference {
  _id?: ObjectId;
  parameter?: ObjectId;
  /** Populated on read, an id on write. */
  profile: ObjectId | ReferenceProfileRow;
  normalFrom?: number | null;
  normalTo?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  /** For text parameters: the values considered normal. */
  textOptions?: string[];
  /** Shown on the report when there is no numeric range (e.g. `< 15`). */
  displayText?: string | null;
  /**
   * False until this laboratory confirms the interval against its own analyser
   * and method. An interval imported from the platform catalogue arrives false;
   * it still flags results — the flag marks provenance, not validity.
   */
  isValidated?: boolean;
}

export interface ParameterReferencePayload {
  profile: ObjectId;
  normalFrom?: number;
  normalTo?: number;
  criticalLow?: number;
  criticalHigh?: number;
  textOptions?: string[];
  displayText?: string;
}

/**
 * The interval a result was actually judged against — a COPY, frozen at
 * evaluation time. Display this, never the parameter's current configuration:
 * if the lab later edits the profile, a report printed a year ago must still
 * show the interval the result was judged against.
 */
export interface ResultReferenceRange {
  profile?: ObjectId | null;
  /** `legacy` = the parameter still uses the old gender+age ranges. */
  source: ReferenceSource;
  normalFrom?: number | null;
  normalTo?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  textOptions?: string[];
  displayText?: string | null;
}

/** The profile record, whether the row embeds it or just its id. */
export function referenceProfileOf(
  reference: ParameterReference | null | undefined,
): ReferenceProfileRow | null {
  const value = reference?.profile;
  return value && typeof value !== 'string' ? value : null;
}

/** Profile activation state as the status badge reads it. */
export function profileActivation(
  profile: ReferenceProfileRow | null | undefined,
): 'live' | 'suspended' | null {
  if (!profile) return null;
  return profile.isActive ? 'live' : 'suspended';
}

/**
 * A one-line rendering of a range, for tables and report rows. Falls back to
 * `displayText` when the lab configured prose instead of numbers, which is the
 * point of that field — and a banded `displayText` written over several lines
 * is joined with " / " here, since a hint under a field has one line. The
 * printed report breaks it back into lines (`referenceLines`).
 */
export function formatRange(
  range: Pick<ResultReferenceRange, 'normalFrom' | 'normalTo' | 'displayText'> | null | undefined,
): string {
  if (!range) return '';
  if (range.displayText) return referenceInline(range.displayText);

  const from = range.normalFrom;
  const to = range.normalTo;
  if (from != null && to != null) return `${from} – ${to}`;
  if (from != null) return `> ${from}`;
  if (to != null) return `< ${to}`;
  return '';
}
