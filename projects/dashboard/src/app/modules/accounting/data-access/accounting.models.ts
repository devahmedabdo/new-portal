import { EntityMeta, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';
import {
  CoverageType,
  DiscountType,
  InsuranceClaimStatus,
  InvoiceStatus,
  PaymentMethod,
} from '../../../core/models/lis.enums';
import { PatientRow } from '../../patients/data-access/patients.models';

/**
 * Accounting (API guide section 6): invoices, payments, insurance and the
 * daily closing.
 */

// ----- invoices (6.1) ---------------------------------------------------------

export interface InvoiceLine {
  test?: ObjectId | { _id: ObjectId; name: LocalizedText; code: string };
  price: number;
  quantity?: number;
}

/**
 * Invoices are created AUTOMATICALLY when a visit is created — there is no
 * create endpoint, only a discount and a cancel.
 */
export interface InvoiceRow extends EntityMeta {
  code?: string;
  visit?: ObjectId | { _id: ObjectId; code: string } | null;
  patient?: ObjectId | PatientRow | null;
  status: InvoiceStatus;
  items?: InvoiceLine[];

  subtotal: number;
  discountType?: DiscountType | null;
  discountValue?: number | null;
  discountAmount: number;
  insuranceCoverage: number;
  /** What the patient owes after coverage and discount. */
  patientShare: number;
  total: number;
  paidAmount: number;
  remainingAmount: number;

  cancelledAt?: string | null;
  cancelReason?: string | null;
}

export interface DiscountPayload {
  discountType: DiscountType;
  discountValue: number;
}

export interface CancelInvoicePayload {
  reason?: string | null;
}

/** `GET /invoices/:id/summary` — the cashier's totals block. */
export interface InvoiceSummary {
  subtotal: number;
  discountAmount: number;
  insuranceCoverage: number;
  patientShare: number;
  total: number;
  paidAmount: number;
  remainingAmount: number;
  status: InvoiceStatus;
}

// ----- payments (6.2) ---------------------------------------------------------

/**
 * One payment record is one payment by one method. A split payment (part
 * cash, part card) is two records against the same invoice.
 */
export interface PaymentRow extends EntityMeta {
  invoice: ObjectId | { _id: ObjectId; code?: string };
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  notes?: string | null;
}

export interface PaymentPayload {
  invoice: ObjectId;
  /** Must be greater than zero. */
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  notes?: string | null;
}

// ----- insurance (6.3) --------------------------------------------------------

export interface InsuranceCompanyRow extends SoftDeletable {
  /** A plain string, like a patient's — a company name is a proper noun. */
  name: string;
  /** Generated as `INS-00001` when omitted. */
  code: string;
  coverageType: CoverageType;
  /** A percentage share, or a fixed amount capped at the subtotal. */
  coverageValue: number;
  priceList?: ObjectId | null;
}

export interface InsuranceCompanyPayload {
  name: string;
  /** Omit to let the backend generate one. */
  code?: string;
  coverageType: CoverageType;
  coverageValue: number;
  priceList?: ObjectId | null;
}

export interface InsuranceClaimRow extends EntityMeta {
  code?: string;
  invoice?: ObjectId | { _id: ObjectId; code?: string } | null;
  visit?: ObjectId | { _id: ObjectId; code: string } | null;
  patient?: ObjectId | PatientRow | null;
  insuranceCompany?: ObjectId | InsuranceCompanyRow | null;
  amount: number;
  status: InsuranceClaimStatus;
  rejectionReason?: string | null;
  notes?: string | null;
}

export interface ClaimStatusPayload {
  status: InsuranceClaimStatus;
  rejectionReason?: string | null;
  notes?: string | null;
}

// ----- daily closing (6.4) ----------------------------------------------------

export interface DailyClosingRow extends EntityMeta {
  date: string;
  branchId?: ObjectId | null;
  totalInvoiced: number;
  totalCollected: number;
  totalDiscount: number;
  totalInsurance: number;
  visitsCount?: number;
  closedBy?: { _id: ObjectId; username: string } | null;
  closedAt?: string | null;
}

/** `GET /daily-closing/summary?date=…` — the day before it is closed. */
export interface DailyClosingSummary {
  date: string;
  totalInvoiced: number;
  totalCollected: number;
  totalDiscount: number;
  totalInsurance: number;
  visitsCount?: number;
  byMethod?: { method: PaymentMethod; amount: number; count?: number }[];
}

export interface CloseDayPayload {
  branchId?: ObjectId | null;
}

// ----- helpers ----------------------------------------------------------------

/** An invoice can still take money while it is issued or partly paid. */
export function isPayable(invoice: InvoiceRow | InvoiceSummary | null): boolean {
  if (!invoice) return false;
  return (
    invoice.remainingAmount > 0 &&
    invoice.status !== 'cancelled' &&
    invoice.status !== 'paid'
  );
}

/** Preview a discount before sending it — the same arithmetic the server does. */
export function discountAmountOf(
  subtotal: number,
  type: DiscountType,
  value: number,
): number {
  if (!value || value <= 0) return 0;
  const amount = type === 'percentage' ? (subtotal * value) / 100 : value;
  return Math.min(Math.max(amount, 0), subtotal);
}

/** Coverage preview: a share of the subtotal, or a fixed amount capped by it. */
export function coverageAmountOf(
  subtotal: number,
  type: CoverageType,
  value: number,
): number {
  if (!value || value <= 0) return 0;
  const amount = type === 'percentage' ? (subtotal * value) / 100 : value;
  return Math.min(amount, subtotal);
}
