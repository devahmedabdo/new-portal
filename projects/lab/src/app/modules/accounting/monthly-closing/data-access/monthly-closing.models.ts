import { ExpenseMethod } from '../../../../core/models/lis.enums';
import { ObjectId } from '../../../../core/models/lis.models';

/**
 * The monthly closing — the lab API's `/monthly-closing`
 * (`apps/lab/src/modules/accounting/monthly-closing/FRONTEND.md`).
 */

/** Who a commission is for: the referring doctor, or the assistant on his record. */
export type CommissionParty = 'doctor' | 'assistant';

/** The month's money. A closed month's are its closing's, frozen; an open month's are worked out live. */
export interface MonthlyFigures {
  visits: number;
  tests: number;
  subtotal: number;
  discount: number;
  /** After discount, before tax — what the commissions are a share of. */
  netBilled: number;
  tax: number;
  total: number;
  insurance: number;
  /** What the month's invoices still owe (at the close, once closed). */
  pending: number;
  cash: number;
  card: number;
  bankTransfer: number;
  insurancePayments: number;
  collected: number;
  /** Every expense dated in the month, commission payments included. */
  expenses: number;
  commissionPayments: number;
  /** `expenses` without the commission payments. */
  otherExpenses: number;
  /** EARNED for the month, paid or not. */
  doctorsCommission: number;
  assistantsCommission: number;
  /** netBilled − otherExpenses − doctorsCommission − assistantsCommission. */
  profit: number;
  /** collected − expenses: the cash view. */
  netCollected: number;
}

/** One doctor's month: what he and his assistant earned, were paid, and are still owed. */
export interface CommissionLine {
  doctor: { _id: ObjectId; name: string; status: 'active' | 'inactive' | 'deleted' | string };
  assistantName: string | null;
  visits: number;
  billed: number;
  doctorEarned: number;
  doctorPaid: number;
  /** Below 0 when more was paid than earned — show it, never hide it. */
  doctorRemaining: number;
  assistantEarned: number;
  assistantPaid: number;
  assistantRemaining: number;
  payments: number;
}

export interface CommissionTotals {
  doctors: number;
  visits: number;
  billed: number;
  doctorEarned: number;
  doctorPaid: number;
  doctorRemaining: number;
  assistantEarned: number;
  assistantPaid: number;
  assistantRemaining: number;
  /** Only what is still owed — an overpayment is never set against another's debt. */
  owed: number;
}

export interface MonthlyClosingMonth {
  /** `YYYY-MM`. */
  month: string;
  tz: string;
  from: string;
  /** The first instant of the next month — excluded. */
  to: string;
  status: 'open' | 'closed';
  /** The month has ended. */
  over: boolean;
  /** Open and over. */
  canClose: boolean;
  closedAt: string | null;
  closedBy: { _id: ObjectId; username?: string | null; name?: unknown } | null;
  figures: MonthlyFigures;
  commissions: { rows: CommissionLine[]; totals: CommissionTotals };
}

export interface PayCommissionPayload {
  month: string;
  tz: string;
  doctor: ObjectId;
  party: CommissionParty;
  /** More than 0, at most what is left. */
  amount: number;
  method: ExpenseMethod;
  /** `yyyy-MM-dd` — the business day the money went. */
  expenseDate: string;
  category?: ObjectId;
  branch?: ObjectId;
  reference?: string;
  notes?: string;
}

/** The month a day falls in, as `YYYY-MM`. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** `YYYY-MM` moved by `months` (negative goes back). */
export function shiftMonth(month: string, months: number): string {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** What is left for one party of a line — never below 0 for paying. */
export function leftFor(line: CommissionLine, party: CommissionParty): number {
  const left = party === 'doctor' ? line.doctorRemaining : line.assistantRemaining;
  return left > 0 ? left : 0;
}

/** The device's IANA zone, the one the month is counted in. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo';
}
