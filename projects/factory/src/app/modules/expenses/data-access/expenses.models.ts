import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';
// The same partner, returned the same way — declared once beside the invoices
// because that is where the detail enrichment was written.
import { InvoicePartner } from '../../receivables/data-access/receivables.models';

/**
 * Where an expense voucher stands.
 *
 * `expenseStatus`, never `status` — that one is the soft-delete lifecycle every
 * ERP record has, and both can be true of one row at once, which is why they
 * are two columns on every table in this app.
 */
export type ExpenseStatus = 'draft' | 'posted' | 'cancelled';

/**
 * Whether the money left when the voucher was written, or is still owed.
 *
 * A property of the document, not a stage of it: a bill paid from petty cash at
 * the gate and one that arrives with thirty days on it are two different things
 * on the day they are recorded.
 *
 * There is deliberately **no "partly paid"**. A part payment is a `Payment`
 * allocated against the voucher, and `paidAmount` is summed from those — a
 * third state here would be a second answer to a question the payments already
 * answer.
 */
export type ExpenseSettlement = 'paid' | 'on_credit';

/** How a summary is sliced. Three groupings, one endpoint. */
export type ExpenseGroupBy = 'category' | 'department' | 'partner';

export const EXPENSE_GROUP_BY: ExpenseGroupBy[] = [
  'category',
  'department',
  'partner',
];

/**
 * A kind of spending, and the account it lands on.
 *
 * The catalogue is the translation between a name a storekeeper recognises and
 * an account an accountant chose — which is the whole reason the voucher form
 * shows categories and **never an account picker**.
 */
export interface ExpenseCategoryRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  /** A leaf, active, EXPENSE account. The server refuses anything else. */
  accountId: ObjectId;
  /** A DEFAULT copied onto a line that states none. Never a rule. */
  departmentId?: ObjectId | null;
  description?: string;
  isActive: boolean;
  account?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    type: string;
  } | null;
  department?: { _id: ObjectId; code: string; name: LocalizedText } | null;
}

/**
 * One kind of spending on one voucher.
 *
 * `accountId` is **snapshotted from the category server-side** and is not an
 * input. Repointing a category later re-classifies nothing already in the
 * books, so a posted voucher's line and its category may name different
 * accounts — and when they do, the line is the truth.
 */
export interface ExpenseLine {
  categoryId: ObjectId;
  /** Snapshotted at write time. Show THIS on a posted voucher. */
  accountId?: ObjectId | null;
  /** The line's own, else the category's. */
  departmentId?: ObjectId | null;
  /** In the base currency, converted server-side. */
  amount: number;
  /** What the bill actually said, when it is not in the base currency. */
  foreignAmount?: number;
  description?: string;
  /**
   * The category, attached by the DETAIL endpoint beside the untouched
   * `categoryId`.
   *
   * The line stores an id and a free-text description; the category's NAME —
   * what a person reads to know what the money was for — reached no response at
   * all. Attached rather than populated over the id, because the voucher's edit
   * modal reads `categoryId` as a string and an object there would empty the
   * picker while compiling perfectly.
   *
   * Retired categories are included: a posted voucher names its category for
   * ever. Absent on a LIST row.
   */
  category?: { _id: ObjectId; code: string; name: LocalizedText } | null;
}

/**
 * A scan of the bill.
 *
 * `fileKey` is an OPAQUE storage handle and never a URL — a pre-signed URL
 * expires, so the bytes are fetched through the API by id instead. Do not build
 * a link out of it.
 */
export interface ExpenseAttachment {
  /** Its own id: a download and a delete both address one scan. */
  _id: ObjectId;
  fileKey: string;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  uploadedAt?: string;
  uploadedBy?: ObjectId | null;
}

/** What the server accepts. SVG is refused — it is executable markup. */
export const EXPENSE_ATTACHMENT_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.pdf';

/** `ERP_MAX_UPLOAD_BYTES` — the server refuses anything larger with a 422. */
export const EXPENSE_ATTACHMENT_MAX_MB = 10;

/** Whether a scan can be shown as a picture rather than offered as a file. */
export function isPreviewable(attachment: {
  fileMimeType?: string;
}): boolean {
  return String(attachment.fileMimeType ?? '').startsWith('image/');
}

/** Fields every priced document in this ERP carries. */
interface DocumentCurrency {
  /** Absent means the base currency — the ordinary case. Do not default it. */
  currencyCode?: string;
  /** The rate used, copied at write time. Never recalculated. */
  exchangeRate?: number;
  exchangeRateSource?: string;
  exchangeRateDate?: string;
}

export interface ExpenseRow extends SoftDeletable, DocumentCurrency {
  code: string;
  expenseDate: string;
  settlement: ExpenseSettlement;
  /** Optional: a government office is not a supplier and never will be. */
  partnerId?: ObjectId | null;
  /** Who was paid, when no partner record fits. */
  payeeName?: string;
  /** The bill's own number. With `partnerId`, the duplicate check. */
  documentNo?: string;
  dueDate?: string;
  lines: ExpenseLine[];
  /**
   * Scans of the bill.
   *
   * **Attachable to a POSTED voucher** — the one place this document departs
   * from its own immutability rule, because the paper arrives after the expense
   * is recorded. A CANCELLED one takes none.
   */
  attachments?: ExpenseAttachment[];
  /** Σ of the lines, in the base currency. Derived. */
  subtotalAmount: number;
  /** RECOVERABLE tax only — an asset, not a cost. Typed, never computed. */
  taxAmount: number;
  /** `subtotal + tax`. Derived. */
  totalAmount: number;
  /**
   * Settled so far, **recomputed** from the posted payments — so it goes DOWN
   * when one is cancelled. Never treat it as a counter you can add to.
   */
  paidAmount: number;
  /** Which till or bank a PAID voucher left from. */
  paymentAccountId?: ObjectId | null;
  expenseStatus: ExpenseStatus;
  foreignSubtotalAmount?: number;
  foreignTaxAmount?: number;
  foreignTotalAmount?: number;
  journalEntryId?: ObjectId | null;
  postedAt?: string | null;
  reference?: string;
  notes?: string;
  partner?: InvoicePartner | null;
}

/** A row from `/expenses/outstanding` — a credit voucher with what is still owed. */
export interface ExpenseOutstandingRow {
  _id: ObjectId;
  code: string;
  partnerId?: ObjectId | null;
  expenseDate: string;
  dueDate?: string;
  documentNo?: string;
  totalAmount: number;
  paidAmount: number;
  /** `total − paid`, computed in the database. Always above a piastre. */
  remainingAmount: number;
  currencyCode?: string;
  partner?: { _id: ObjectId; name: string } | null;
}

/** One row of `/expenses/summary`. */
export interface ExpenseSummaryRow {
  /** The category, department or partner id. **Null is a real value.** */
  groupId: ObjectId | null;
  /** Resolved server-side, retired rows included. Null on an unattributed row. */
  name: LocalizedText | string | null;
  amount: number;
  lineCount: number;
  expenseCount: number;
  /** Percent of the window's total, or **null** when the total is zero. */
  share: number | null;
}

export interface ExpenseSummary {
  from: string;
  to: string;
  groupBy: ExpenseGroupBy;
  total: number;
  rows: ExpenseSummaryRow[];
}

// ── payloads ────────────────────────────────────────────────────────────────

export interface ExpenseCategoryPayload {
  code?: string;
  name?: LocalizedText;
  accountId?: ObjectId;
  departmentId?: ObjectId;
  description?: string;
  isActive?: boolean;
}

export interface ExpenseLinePayload {
  categoryId: ObjectId;
  /** Read as a figure in the BILL's currency. The server converts it. */
  amount: number;
  departmentId?: ObjectId;
  description?: string;
}

export interface ExpensePayload {
  expenseDate?: string;
  settlement?: ExpenseSettlement;
  partnerId?: ObjectId;
  payeeName?: string;
  documentNo?: string;
  dueDate?: string;
  lines?: ExpenseLinePayload[];
  /** Read in the bill's currency, like every other figure on the document. */
  taxAmount?: number;
  paymentAccountId?: ObjectId;
  currencyCode?: string;
  exchangeRate?: number;
  reference?: string;
  notes?: string;
}

// ── derived, and mirrored from the server ───────────────────────────────────

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * What is still owed on a voucher.
 *
 * Derived, never stored — the same reason no account in this ERP stores a
 * balance. `paidAmount` is itself recomputed from the posted payments, so this
 * follows it down when one is cancelled.
 */
export function remainingOf(
  expense: Pick<ExpenseRow, 'totalAmount' | 'paidAmount'>,
): number {
  return round2(
    Number(expense.totalAmount ?? 0) - Number(expense.paidAmount ?? 0),
  );
}

/**
 * Whether a voucher is settled.
 *
 * A piastre of tolerance, deliberately: the server's `/outstanding` pipeline
 * drops anything at or below `0.009`, and a screen that disagreed would show a
 * row the report had already dropped.
 */
export function isSettled(
  expense: Pick<ExpenseRow, 'totalAmount' | 'paidAmount'>,
): boolean {
  return remainingOf(expense) <= 0.009;
}

/**
 * Whether the voucher has anything left to settle.
 *
 * A **PAID** voucher never does — it settled itself at the till, and its entry
 * already credited the cash. Allocating a payment to one would record the same
 * money leaving twice, which the server refuses with `allocationExpenseNotCredit`.
 */
export function isSettleable(
  expense: Pick<ExpenseRow, 'settlement' | 'expenseStatus' | 'totalAmount' | 'paidAmount'>,
): boolean {
  return (
    expense.settlement === 'on_credit' &&
    expense.expenseStatus === 'posted' &&
    !isSettled(expense)
  );
}

/**
 * Whether scans may be added or removed.
 *
 * Deliberately NOT `expenseIsEditable`: a posted voucher is frozen in every
 * other respect and still accepts a scan, because an attachment is evidence
 * ABOUT the document rather than part of it. Only a cancelled one refuses.
 */
export function canAttach(
  expense: Pick<ExpenseRow, 'expenseStatus'> | null | undefined,
): boolean {
  return !!expense && expense.expenseStatus !== 'cancelled';
}

/** Only a draft may be edited, deleted, or posted. */
export function expenseIsEditable(
  expense: Pick<ExpenseRow, 'expenseStatus'> | null | undefined,
): boolean {
  return expense?.expenseStatus === 'draft';
}

/**
 * The subtotal a line editor shows while somebody types.
 *
 * The server derives this from the same lines and the form must not disagree
 * with it before the save — a total that changes on save is a form nobody
 * trusts.
 */
export function subtotalOf(
  lines: { amount: number | string }[],
): number {
  return round2(
    lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0),
  );
}

/**
 * `subtotal + tax`.
 *
 * The tax is added rather than folded in, because it is a RECOVERABLE tax — an
 * asset the factory will reclaim, booked to its own account and deliberately
 * absent from the expense accounts. A tax that cannot be reclaimed belongs in
 * a line amount instead.
 */
export function totalOf(subtotal: number, tax: number | string): number {
  return round2(subtotal + (Number(tax) || 0));
}

/**
 * How overdue a credit voucher is, in days. Negative means not yet due.
 *
 * `null` when it carries no due date, which is ordinary, and must render as a
 * dash rather than as zero days overdue.
 */
export function daysOverdue(
  expense: Pick<ExpenseOutstandingRow, 'dueDate'>,
  asOf: Date = new Date(),
): number | null {
  if (!expense.dueDate) return null;
  const ms = asOf.getTime() - new Date(expense.dueDate).getTime();
  return Math.floor(ms / 86_400_000);
}

/**
 * A row's share of the window, as a percent.
 *
 * **Multiply before dividing.** `Math.round((11500 / 20000) * 100)` is 57, not
 * 58, because `0.575 * 100` is `57.49999999999999` in binary floating point —
 * every exact half-way mark rounds the wrong way.
 *
 * `null` rather than 0 when the window is empty: a share of nothing is
 * undefined, not zero, and the server sends `null` for the same reason.
 */
export function shareOf(amount: number, total: number): number | null {
  if (!total) return null;
  return Math.round((Number(amount) * 1000) / total) / 10;
}

/**
 * The `isActive` flag, as the value the shared status badge renders.
 *
 * Copied rather than imported from another area's models for the reason the
 * inventory, HR and manufacturing bundles each carry their own: a data-access
 * folder that reaches into a sibling module binds the two together for one
 * three-line helper.
 */
export function usableValue(
  row: { isActive?: boolean } | null | undefined,
): string {
  return row?.isActive ? 'true' : 'false';
}
