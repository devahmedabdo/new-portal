import { EntityMeta, LocalizedText, ObjectId, SoftDeletable, UserStamp } from '../../../core/models/lis.models';
import {
  CoverageType,
  DiscountType,
  ExpenseMethod,
  InsuranceClaimStatus,
  InvoiceStatus,
  PaymentMethod,
} from '../../../core/models/lis.enums';
import { PatientRow } from '../../patients/data-access/patients.models';

/**
 * Accounting (API guide section 6): invoices, payments, insurance, the daily
 * closing and expenses.
 */

// ----- invoices (6.1) ---------------------------------------------------------

export interface InvoiceLine {
  test?: ObjectId | { _id: ObjectId; name: string; code: string };
  price: number;
  quantity?: number;
  /** The line's list amount, before the discount and the tax. */
  total?: number;
  unitPrice?: number;
  /** Tax columns (6.6), snapshotted when the line was billed. Absent on a pre-tax line. */
  discountShare?: number;
  netAmount?: number;
  taxAmount?: number;
  grossAmount?: number;
  taxCode?: ObjectId | null;
  taxCodeCode?: string | null;
  taxRate?: number;
  taxKind?: TaxKind | null;
}

// ----- taxes (6.6) ------------------------------------------------------------

/** `standard` is taxed at its rate; `zero` and `exempt` both bill nothing, and a return keeps them apart. */
export type TaxKind = 'standard' | 'zero' | 'exempt';
export const TAX_KINDS: readonly TaxKind[] = ['standard', 'zero', 'exempt'];

/** Fixed on the invoice when it was issued: the lab's settings then, not now. */
export type InvoiceTaxMode = 'none' | 'exclusive' | 'inclusive';

/** One row of an invoice's tax summary: its lines under one code and rate. */
export interface InvoiceTaxRow {
  taxCode?: ObjectId | null;
  code?: string | null;
  kind?: TaxKind | null;
  rate: number;
  /** The value taxed, after the discount. */
  base: number;
  tax: number;
}

export interface TaxCodeRow extends SoftDeletable {
  /** Upper-cased, unique among live codes. */
  code: string;
  name: LocalizedText;
  /** A percent, 0–100. `zero` and `exempt` codes are always 0. */
  rate: number;
  kind: TaxKind;
  notes?: string | null;
}

export interface TaxCodePayload {
  code: string;
  name: LocalizedText;
  rate: number;
  kind: TaxKind;
  isActive?: boolean;
  /** `''` clears it — the server reads a `null` as "left out". */
  notes?: string;
}

/** `GET /tax-codes/settings` — off until the laboratory turns it on. */
export interface TaxSettings {
  enabled: boolean;
  /** The price lists already contain the tax (`inclusive`); otherwise it is added on top. */
  pricesIncludeTax: boolean;
  /** Billed when neither the test nor its category names a code. `null`: untaxed. */
  defaultTaxCode: ObjectId | null;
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
  /** `none` on every invoice issued with tax off, including all pre-tax ones. */
  taxMode?: InvoiceTaxMode;
  /** Value excluding tax, after the discount. ABSENT on a pre-tax invoice: read `total - taxAmount`. */
  netAmount?: number;
  taxAmount?: number;
  taxBreakdown?: InvoiceTaxRow[];
  /** The insurer's terms frozen at issue — a later contract change never re-prices this invoice. */
  insuranceTerms?: { coverageType: CoverageType; coverageValue: number } | null;
  insuranceCoverage: number;
  /** What the patient owes after coverage and discount, tax included. */
  patientShare: number;
  /** What the invoice bills: net + tax. */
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
  taxMode?: InvoiceTaxMode;
  netAmount?: number;
  taxAmount?: number;
  taxBreakdown?: InvoiceTaxRow[];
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
  /** A bare id from `GET /payments` — the list populates only `collectedBy`. */
  invoice: ObjectId | { _id: ObjectId; code?: string };
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  notes?: string | null;
  /** When the money was taken, stamped by the server. */
  collectedAt?: string | null;
  /** Who took it — populated by the list as `username name`. */
  collectedBy?: ObjectId | UserStamp | null;
  /**
   * Set once the payment was CANCELLED. A cancelled payment is kept on record
   * but counts for nothing — the invoice's paid amount, the daily closing and
   * the dashboard all leave it out.
   */
  cancelledAt?: string | null;
  cancelledBy?: ObjectId | UserStamp | null;
  cancelReason?: string | null;
}

export const isPaymentCancelled = (payment: Pick<PaymentRow, 'cancelledAt'>): boolean =>
  !!payment.cancelledAt;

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

/**
 * One day's figures — `GET /daily-closing/summary`, and every closing record.
 *
 * `closed` is the snapshot taken when the day was closed: nothing edited since
 * moves it. `open` is the same figures worked out live, for reconciling the
 * drawer before the day is closed.
 */
export interface DailyClosingSummary {
  _id?: ObjectId;
  date: string;
  branch?: ObjectId | { _id: ObjectId; name?: string } | null;
  status: 'open' | 'closed';
  totalVisits: number;
  totalTests: number;
  /** Every payment taken that day, by every method. */
  totalRevenue: number;
  totalCash: number;
  totalCard: number;
  totalBankTransfer: number;
  totalDiscount: number;
  totalInsurance: number;
  /** Tax billed on the day's invoices. Absent on a day closed before tax existed. */
  totalTax?: number;
  /** Still owed on the day's invoices. */
  totalPending: number;
  /** Everything paid out, by any method (6.5). */
  totalExpenses: number;
  /** The part of it paid out of the till. */
  totalCashExpenses: number;
  /** Cash taken minus cash paid out — what the drawer should hold. May be negative. */
  netCash: number;
  /** Set on a closed day, populated with the user's bilingual name. */
  closedBy?: ObjectId | { _id: ObjectId; username?: string; name?: LocalizedText } | null;
  /** On a closed day: when the close was taken. */
  createdAt?: string;
}

/** A closing record: a `closed` summary with its record metadata. */
export type DailyClosingRow = DailyClosingSummary & EntityMeta;

export interface CloseDayPayload {
  branchId?: ObjectId | null;
}

// ----- expenses (6.5) ---------------------------------------------------------

export interface ExpenseCategoryRow extends SoftDeletable {
  /** One name, like a test category's. */
  name: string;
  /** Generated as `EXC-00001` when omitted. */
  code: string;
  description?: string | null;
  /** Inactive: offered for no new expense, while old ones keep their heading. */
  isActive: boolean;
}

export interface ExpenseCategoryPayload {
  name: string;
  /** Omit to let the backend generate one. */
  code?: string;
  description?: string | null;
  isActive?: boolean;
}

/**
 * One amount the laboratory paid out.
 *
 * `expenseDate` is the business day it belongs to — the one the daily closing
 * counts it under. Once that day is closed the expense is read-only: the server
 * refuses any change, deletion or restore at `expenseDate`.
 */
export interface ExpenseRow extends SoftDeletable {
  code: string;
  category: ObjectId | { _id: ObjectId; name: string; code: string };
  amount: number;
  method: ExpenseMethod;
  expenseDate: string;
  /** Populated with the branch's bilingual name. */
  branch?: ObjectId | { _id: ObjectId; name: LocalizedText } | null;
  /**
   * From the supplier directory — populated WHATEVER its state (retired, or
   * `status: 'deleted'` since), so an old expense still names who was paid.
   */
  supplier?:
    | ObjectId
    | { _id: ObjectId; name: string; code?: string; isActive?: boolean; status?: 'active' | 'inactive' | 'deleted' }
    | null;
  /**
   * The supplier bill this expense pays (part of), when it is a bill payment.
   * Made by paying the bill, never by `POST /expenses`; its supplier is the
   * bill's and cannot change, and a new amount must still fit the bill.
   */
  bill?:
    | ObjectId
    | { _id: ObjectId; code: string; reference?: string | null; amount: number; paidAmount: number; billStatus: string; status?: string }
    | null;
  payee?: string | null;
  reference?: string | null;
  notes?: string | null;
  /**
   * A doctor's or an assistant's commission, paid from the monthly closing
   * (`/monthly-closing`): whose, and for which month (`YYYY-MM`). Never made
   * by `POST /expenses`.
   */
  commissionDoctor?: ObjectId | null;
  commissionParty?: 'doctor' | 'assistant' | null;
  commissionMonth?: string | null;
}

export interface ExpensePayload {
  category: ObjectId;
  /** Greater than zero. */
  amount: number;
  method: ExpenseMethod;
  /** `yyyy-MM-dd` — the business day. */
  expenseDate: string;
  branch?: ObjectId | null;
  /** The supplier's id; `''` unlinks it (on a create: none). A `null` is ignored by the API. */
  supplier?: ObjectId | '';
  payee?: string | null;
  reference?: string | null;
  notes?: string | null;
  /** Omit to let the backend generate `EXP-00001`. */
  code?: string;
}

export type ExpenseGrouping = 'category' | 'method';

/** `GET /expenses/summary` — a window's totals, largest group first, with the grand total. */
export interface ExpenseSummary {
  from: string;
  to: string;
  groupBy: ExpenseGrouping;
  total: number;
  count: number;
  groups: {
    /** The category id, or the method. */
    key: string | null;
    /** Set when grouped by category — even for a category deleted since. */
    name?: string | null;
    code?: string | null;
    total: number;
    count: number;
  }[];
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

/** The id of a reference, whether the row populated it or not. */
export function refId(value: ObjectId | { _id: ObjectId } | null | undefined): ObjectId | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/**
 * `yyyy-MM-dd` in the viewer's own calendar — the shape the date picker emits.
 * Never `toISOString()`: after midnight UTC it names yesterday for half the day.
 */
export function localDay(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The first day of the month `day` falls in, as `yyyy-MM-dd`. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/**
 * The day an expense belongs to, as the picker holds it. The API stores the
 * picked day at midnight UTC, so the first ten characters ARE that day.
 */
export function expenseDay(value: string | null | undefined): string {
  return value ? String(value).slice(0, 10) : localDay();
}
