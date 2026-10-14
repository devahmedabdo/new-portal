import { LocalizedText, ObjectId, SoftDeletable } from '../../../../core/models/lis.models';
import { ExpenseMethod } from '../../../../core/models/lis.enums';
import { SupplierRef } from '../../../suppliers/data-access/suppliers.models';
import { ExpenseRow } from '../../data-access/accounting.models';

/**
 * What the laboratory OWES a supplier (`/supplier-bills`) — see the backend's
 * `modules/accounting/supplier-bills/FRONTEND.md`.
 *
 * A bill is a debt, not money that moved: it is paid off by EXPENSES linked to
 * it, which the daily closing counts as it counts every expense. The server
 * keeps `paidAmount` (Σ its live payments) and `billStatus`; what is left is
 * `amount - paidAmount` — show it, never keep a figure of your own.
 */
export type SupplierBillStatus = 'unpaid' | 'partially_paid' | 'paid';
export const SUPPLIER_BILL_STATUSES: readonly SupplierBillStatus[] = ['unpaid', 'partially_paid', 'paid'];

export interface SupplierBillRow extends SoftDeletable {
  /** Generated as `BILL-00001` when left blank; upper-cased. */
  code: string;
  /** Populated whatever the supplier's state. */
  supplier: ObjectId | SupplierRef;
  /** The day it was issued. */
  billDate: string;
  dueDate?: string | null;
  /** The supplier's own invoice number. */
  reference?: string | null;
  /** The heading its payments are filed under. */
  category: ObjectId | { _id: ObjectId; name: string; code: string };
  branch?: ObjectId | { _id: ObjectId; name: LocalizedText } | null;
  amount: number;
  /** Σ its live payments — kept by the server. */
  paidAmount: number;
  /** Not `status`: that is the soft delete. */
  billStatus: SupplierBillStatus;
  notes?: string | null;
}

/**
 * `POST /supplier-bills`, `PATCH /supplier-bills/:id`. Days go as `yyyy-MM-dd`.
 * `dueDate: ''` clears it — the API drops a `null` as "not sent".
 */
export interface SupplierBillPayload {
  supplier: ObjectId;
  billDate: string;
  dueDate?: string;
  reference?: string;
  category: ObjectId;
  branch?: ObjectId | null;
  amount: number;
  notes?: string;
  code?: string;
}

/**
 * `POST /supplier-bills/:id/payments` — records an EXPENSE linked to the bill.
 * `category`, `branch` and `reference` default to the bill's.
 */
export interface BillPaymentPayload {
  amount: number;
  method: ExpenseMethod;
  /** The business day the money went — the day the closing counts it under. */
  expenseDate: string;
  category?: ObjectId;
  branch?: ObjectId;
  reference?: string;
  notes?: string;
}

/** What a payment answers: the bill recounted, and the expense it recorded. */
export interface BillPaymentResult {
  bill: SupplierBillRow;
  payment: ExpenseRow;
}

/** What is owed to a supplier now, over its live bills. */
export interface SupplierBalance {
  count: number;
  billed: number;
  paid: number;
  /** What is still owed. */
  remaining: number;
  /** Bills not fully paid. */
  open: number;
  /** The part of `remaining` on bills past their due date. */
  overdue: number;
  /** The earliest due date among open bills; null when none has one. */
  nextDue: string | null;
}

/** `GET /supplier-bills/outstanding` — every supplier still owed, largest first. */
export interface OutstandingBills {
  suppliers: (SupplierBalance & { supplier: { _id: ObjectId; code?: string; name?: string } })[];
  totals: { suppliers: number; billed: number; paid: number; remaining: number; overdue: number; open: number };
}

/** What is left on a bill — never below zero. */
export function billRemaining(bill: Pick<SupplierBillRow, 'amount' | 'paidAmount'>): number {
  // Multiplied first, so float noise never leaves a phantom piastre.
  return Math.max(0, Math.round(bill.amount * 100 - (bill.paidAmount ?? 0) * 100) / 100);
}

/** Past its due date with something still left to pay. */
export function billOverdue(bill: Pick<SupplierBillRow, 'amount' | 'paidAmount' | 'dueDate'>, today: string): boolean {
  return !!bill.dueDate && billRemaining(bill) > 0 && String(bill.dueDate).slice(0, 10) < today;
}

/** The badge a bill wears: its status, or `overdue` when it is late. */
export function billBadge(
  bill: Pick<SupplierBillRow, 'amount' | 'paidAmount' | 'dueDate' | 'billStatus'>,
  today: string,
): { key: SupplierBillStatus | 'overdue'; color: 'error' | 'warning' | 'success' | 'neutral' } {
  if (billOverdue(bill, today)) return { key: 'overdue', color: 'error' };
  if (bill.billStatus === 'paid') return { key: 'paid', color: 'success' };
  if (bill.billStatus === 'partially_paid') return { key: 'partially_paid', color: 'warning' };
  return { key: 'unpaid', color: 'neutral' };
}
