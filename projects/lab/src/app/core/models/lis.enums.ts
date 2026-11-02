import { Color } from '@space/ui';

/**
 * Every enum the Space LIS API returns (API guide section 10), plus the
 * display maps the UI shares. Keeping the badge colors here means a status
 * renders identically on every screen that shows it.
 */

// ----- patients ---------------------------------------------------------------
export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

// ----- tests ------------------------------------------------------------------
export const SAMPLE_TYPES = ['blood', 'urine', 'stool', 'culture', 'swab', 'other'] as const;
export type SampleType = (typeof SAMPLE_TYPES)[number];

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

// ----- visits -----------------------------------------------------------------
export const VISIT_STATUSES = [
  'pending',
  'sample_collected',
  'in_progress',
  'completed',
  'delivered',
  'cancelled',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const VISIT_PRIORITIES = ['normal', 'urgent', 'critical'] as const;
export type VisitPriority = (typeof VISIT_PRIORITIES)[number];

export const VISIT_ITEM_STATUSES = [
  'pending',
  'sample_collected',
  'in_progress',
  'resulted',
  'verified',
] as const;
export type VisitItemStatus = (typeof VISIT_ITEM_STATUSES)[number];

// ----- results ----------------------------------------------------------------
export const RESULT_STATUSES = ['pending', 'resulted', 'verified', 'amended'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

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

// ----- critical alerts --------------------------------------------------------
export const ALERT_STATUSES = ['pending', 'acknowledged', 'failed'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const NOTIFICATION_CHANNELS = ['phone_call', 'sms', 'in_person', 'system'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

// ----- accounting -------------------------------------------------------------
export const INVOICE_STATUSES = [
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'cancelled',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const DISCOUNT_TYPES = ['percentage', 'fixed'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export const PAYMENT_METHODS = ['cash', 'card', 'insurance', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** How an expense was paid: a payment's methods less `insurance`, which pays a lab, not its bills. */
export const EXPENSE_METHODS = ['cash', 'card', 'bank_transfer'] as const;
export type ExpenseMethod = (typeof EXPENSE_METHODS)[number];

export const INSURANCE_CLAIM_STATUSES = [
  'pending',
  'submitted',
  'approved',
  'rejected',
  'paid',
] as const;
export type InsuranceClaimStatus = (typeof INSURANCE_CLAIM_STATUSES)[number];

export const PRICE_LIST_TYPES = ['standard', 'corporate', 'insurance'] as const;
export type PriceListType = (typeof PRICE_LIST_TYPES)[number];

export const COVERAGE_TYPES = ['percentage', 'fixed'] as const;
export type CoverageType = (typeof COVERAGE_TYPES)[number];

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

export const VISIT_STATUS_COLOR: Record<VisitStatus, Color> = {
  pending: 'neutral',
  sample_collected: 'secondary',
  in_progress: 'warning',
  completed: 'success',
  delivered: 'success',
  cancelled: 'error',
};

export const VISIT_ITEM_STATUS_COLOR: Record<VisitItemStatus, Color> = {
  pending: 'neutral',
  sample_collected: 'secondary',
  in_progress: 'warning',
  resulted: 'primary',
  verified: 'success',
};

export const VISIT_PRIORITY_COLOR: Record<VisitPriority, Color> = {
  normal: 'neutral',
  urgent: 'warning',
  critical: 'error',
};

export const RESULT_STATUS_COLOR: Record<ResultStatus, Color> = {
  pending: 'neutral',
  resulted: 'primary',
  verified: 'success',
  amended: 'warning',
};

export const ALERT_STATUS_COLOR: Record<AlertStatus, Color> = {
  pending: 'error',
  acknowledged: 'success',
  failed: 'warning',
};

export const INVOICE_STATUS_COLOR: Record<InvoiceStatus, Color> = {
  draft: 'neutral',
  issued: 'primary',
  partially_paid: 'warning',
  paid: 'success',
  cancelled: 'error',
};

export const CLAIM_STATUS_COLOR: Record<InsuranceClaimStatus, Color> = {
  pending: 'neutral',
  submitted: 'primary',
  approved: 'success',
  rejected: 'error',
  paid: 'success',
};

/** Criticals are the flags that raise an alert and block sign-off until handled. */
export function isCriticalFlag(flag: ResultFlag | null | undefined): boolean {
  return flag === 'critical_low' || flag === 'critical_high';
}

/** Any flag that is not a plain in-range value. */
export function isAbnormalFlag(flag: ResultFlag | null | undefined): boolean {
  return !!flag && flag !== 'normal' && flag !== 'negative';
}
