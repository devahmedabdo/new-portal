import { Color } from '@space/ui';

/**
 * The enums of a laboratory's results and reference intervals (API guide
 * section 10), and the display maps every screen showing a flag shares — so a
 * reading renders identically in the lab app and in the portal.
 *
 * The rest of the API's enums (visits, invoices, payments…) are the lab app's
 * alone and stay in its `core/models/lis.enums.ts`, which re-exports these.
 */

// ----- patients ---------------------------------------------------------------
export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

// ----- tests ------------------------------------------------------------------
export const VALUE_TYPES = ['numeric', 'text', 'boolean', 'ratio'] as const;
export type ValueType = (typeof VALUE_TYPES)[number];

export const REFERENCE_GENDERS = ['male', 'female', 'both'] as const;
export type ReferenceGender = (typeof REFERENCE_GENDERS)[number];

// ----- reference profiles (API guide section 13) ------------------------------

/**
 * Age bands are meaningless without a unit — `{ from: 5 }` is rejected with 422.
 * Pediatric bands need day/month precision, so the unit is part of every band.
 */
export const AGE_UNITS = ['day', 'month', 'year'] as const;
export type AgeUnit = (typeof AGE_UNITS)[number];

/**
 * A profile condition's gender. Deliberately NOT `ReferenceGender` above: the
 * legacy per-parameter ranges use `both` as their catch-all, while a profile
 * condition uses `any` (and omitting the field means the same thing). The two
 * enums are validated separately server-side.
 */
export const PROFILE_GENDERS = ['male', 'female', 'any'] as const;
export type ProfileGender = (typeof PROFILE_GENDERS)[number];

export const MENOPAUSAL_STATUSES = [
  'premenopausal',
  'perimenopausal',
  'postmenopausal',
] as const;
export type MenopausalStatus = (typeof MENOPAUSAL_STATUSES)[number];

/** Sample context, never a permanent patient property. */
export const CYCLE_PHASES = ['menstrual', 'follicular', 'ovulatory', 'luteal'] as const;
export type CyclePhase = (typeof CYCLE_PHASES)[number];

/**
 * Chosen at reception and sent on the visit (`pregnancyTrimester`). A visit from
 * before that carries weeks instead, from which the server derives it.
 */
export const TRIMESTERS = [1, 2, 3] as const;
export type Trimester = (typeof TRIMESTERS)[number];

/**
 * Where the interval a result was judged against came from. `legacy` means the
 * parameter still carries the old gender+age ranges and has no profile-based
 * references yet; both render identically. `custom` was typed at entry for
 * that one result — the catalogue was not changed.
 */
export const REFERENCE_SOURCES = ['profile', 'legacy', 'custom'] as const;
export type ReferenceSource = (typeof REFERENCE_SOURCES)[number];

// ----- results ----------------------------------------------------------------
export const RESULT_FLAGS = [
  'normal',
  'low',
  'high',
  'critical_low',
  'critical_high',
  'positive',
  'negative',
] as const;
export type ResultFlag = (typeof RESULT_FLAGS)[number];

// ----- display maps -----------------------------------------------------------

/**
 * Result-flag treatment (API guide section 10). Criticals are the flags that
 * raised an alert and still need acknowledgement, so they read red; low/high
 * are advisory amber.
 */
export const RESULT_FLAG_COLOR: Record<ResultFlag, Color> = {
  normal: 'neutral',
  low: 'warning',
  high: 'warning',
  critical_low: 'error',
  critical_high: 'error',
  positive: 'error',
  negative: 'neutral',
};

/** Arrow shown beside an out-of-range value. */
export const RESULT_FLAG_ICON: Record<ResultFlag, string> = {
  normal: '',
  low: 'arrow-down',
  high: 'arrow-up',
  critical_low: 'arrow-down',
  critical_high: 'arrow-up',
  positive: '',
  negative: '',
};

/** Criticals are the flags that raise an alert and block sign-off until handled. */
export function isCriticalFlag(flag: ResultFlag | null | undefined): boolean {
  return flag === 'critical_low' || flag === 'critical_high';
}

/** Any flag that is not a plain in-range value. */
export function isAbnormalFlag(flag: ResultFlag | null | undefined): boolean {
  return !!flag && flag !== 'normal' && flag !== 'negative';
}
