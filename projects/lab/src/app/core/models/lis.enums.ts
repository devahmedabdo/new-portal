import { Color } from '@space/ui';

/**
 * Every enum the Space LIS API returns (API guide section 10), plus the
 * display maps the UI shares. Keeping the badge colors here means a status
 * renders identically on every screen that shows it.
 *
 * The enums of results and reference intervals — genders, value types, the
 * profile conditions, result flags and their colours — are shared with the
 * portal and declared once in `@lab-shared/models`; re-exported here.
 */
export {
  AGE_UNITS,
  CYCLE_PHASES,
  GENDERS,
  MENOPAUSAL_STATUSES,
  PROFILE_GENDERS,
  REFERENCE_GENDERS,
  REFERENCE_SOURCES,
  RESULT_FLAGS,
  RESULT_FLAG_COLOR,
  RESULT_FLAG_ICON,
  TRIMESTERS,
  VALUE_TYPES,
  isAbnormalFlag,
  isCriticalFlag,
  type AgeUnit,
  type CyclePhase,
  type Gender,
  type MenopausalStatus,
  type ProfileGender,
  type ReferenceGender,
  type ReferenceSource,
  type ResultFlag,
  type Trimester,
  type ValueType,
} from '@lab-shared/models';

// ----- patients ---------------------------------------------------------------
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

// ----- tests ------------------------------------------------------------------
export const SAMPLE_TYPES = ['blood', 'urine', 'stool', 'culture', 'swab', 'other'] as const;
export type SampleType = (typeof SAMPLE_TYPES)[number];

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

/**
 * The steps a claim may take from each status — MIRRORS `validTransitions` in the lab API's
 * `InsuranceClaimsService.updateStatus`, which refuses any other. Offering all five let a
 * person pick «approved» on a pending claim and be told no (found 2026-12-06).
 */
export const CLAIM_NEXT_STATUSES: Record<InsuranceClaimStatus, readonly InsuranceClaimStatus[]> = {
  pending: ['submitted'],
  submitted: ['approved', 'rejected'],
  approved: ['paid'],
  rejected: ['submitted'],
  paid: [],
};

export const PRICE_LIST_TYPES = ['standard', 'corporate', 'insurance'] as const;
export type PriceListType = (typeof PRICE_LIST_TYPES)[number];

export const COVERAGE_TYPES = ['percentage', 'fixed'] as const;
export type CoverageType = (typeof COVERAGE_TYPES)[number];

// ----- display maps -----------------------------------------------------------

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

