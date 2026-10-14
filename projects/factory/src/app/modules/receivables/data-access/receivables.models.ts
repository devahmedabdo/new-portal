import {
  LineItemRef,
  LocalizedText,
  ObjectId,
} from '../../../core/models/erp.models';
import { SoftDeletable } from '../../../core/models/erp.models';

/**
 * Where an invoice stands.
 *
 * `invoiceStatus`, never `status` — that is the soft-delete lifecycle every ERP
 * record has, and both can be true of one row at once, which is why they are
 * two columns on every table in this app.
 */
export type ErpInvoiceStatus = 'draft' | 'posted' | 'cancelled';

/** Which way the money went. */
export type PaymentDirection = 'supplier_payment' | 'customer_receipt';

export type ErpPaymentMethod = 'cash' | 'bank_transfer' | 'cheque' | 'offset';

export type PaymentStatus = 'draft' | 'posted' | 'cancelled';

/**
 * The other side of the trade, as a DOCUMENT read returns it.
 *
 * A list projects `name code`; `GET /:id` attaches the whole record, because
 * a printed tax invoice has to carry the buyer's address and tax registration
 * number and neither was reaching the client.
 */
export interface InvoicePartner {
  _id: ObjectId;
  code: string;
  name: string;
  /**
   * Present on a DETAIL read only.
   *
   * A list row still carries `name` and `code` and nothing else — the server
   * populates `name code` there and attaches the whole partner on `GET /:id`.
   * So a screen reading `partner.taxNumber` off a LIST row gets `undefined`
   * for ever and renders a blank where a tax number belongs, with nothing
   * anywhere saying so. Read these on a document you fetched by id.
   */
  address?: string;
  city?: string;
  phone?: string;
  email?: string;
  taxNumber?: string;
  commercialRegister?: string;
  contactPerson?: string;
}

/**
 * One line of an invoice.
 *
 * `unitPrice` and `lineTotal` are **in the base currency**, converted
 * server-side; `foreignUnitPrice`/`foreignLineTotal` are what was actually
 * billed. When loading a line back into an editor read the **foreign** figure —
 * loading the converted one re-converts it on the next save.
 */
export interface InvoiceLine {
  itemId: ObjectId;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  foreignUnitPrice?: number;
  foreignLineTotal?: number;
  notes?: string;
  /**
   * The item, attached by the DETAIL endpoint beside the untouched `itemId`.
   *
   * A line stores an id and nothing else — no name, no code, no unit — so a
   * printed invoice could not name what it sold. The server attaches this on
   * `GET /:id` rather than populating over `itemId`, because the edit modal
   * reads `String(line.itemId)` and an object there becomes
   * `"[object Object]"` while compiling perfectly.
   *
   * Absent on a LIST row. `baseUomId` arrives populated, which is where the
   * unit printed beside a quantity comes from.
   */
  item?: LineItemRef | null;
}

export interface PurchaseInvoiceLine extends InvoiceLine {
  goodsReceiptId?: ObjectId | null;
}

export interface SalesInvoiceLine extends InvoiceLine {
  deliveryNoteId?: ObjectId | null;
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

export interface PurchaseInvoiceRow extends SoftDeletable, DocumentCurrency {
  code: string;
  /** The supplier's own number, and the duplicate check. */
  supplierInvoiceNo: string;
  partnerId: ObjectId;
  invoiceDate: string;
  dueDate?: string;
  goodsReceiptIds: ObjectId[];
  lines: PurchaseInvoiceLine[];
  /**
   * Σ of the lines, BEFORE tax. Derived server-side and stripped if sent.
   */
  subtotalAmount: number;
  /**
   * Which rate was applied. Kept for REPORTING, never for maths — the tax
   * return groups by it, and it is what makes "zero-rated" and "nobody typed a
   * figure" two states instead of one blank.
   */
  taxCodeId?: ObjectId | null;
  /**
   * The rate as a PERCENT, **snapshotted** when the invoice was written.
   *
   * Show THIS, never the rate of the code it names: raising 14% to 15% next
   * year re-prices nothing already invoiced, so on an old invoice the two will
   * differ and the invoice is right.
   */
  taxRate?: number;
  /**
   * Recoverable INPUT tax — an asset the factory reclaims, on its own account. A tax that cannot be reclaimed belongs in the line price instead.
   *
   * Picking a tax code fills this in from `subtotal x rate` and then leaves
   * it alone — the catalogue proposes, the document decides. A rounding
   * convention or a part-exempt line makes the two differ, and what stands
   * here is what was actually billed.
   */
  taxAmount: number;
  /** `subtotal + tax`. Derived. */
  totalAmount: number;
  /**
   * Settled so far, **recomputed** from the posted payments — so it goes DOWN
   * when one is cancelled. Never treat it as a running counter you can add to.
   */
  paidAmount: number;
  invoiceStatus: ErpInvoiceStatus;
  foreignSubtotalAmount?: number;
  foreignTaxAmount?: number;
  foreignTotalAmount?: number;
  journalEntryId?: ObjectId | null;
  postedAt?: string | null;
  reference?: string;
  notes?: string;
  partner?: InvoicePartner | null;

  /*
   * ── attached by the DETAIL read only ────────────────────────────────────
   *
   * `GET /purchase-invoices/:id` returns these BESIDE the ids they came from,
   * never in place of them — populating `goodsReceiptIds` itself turns every
   * `String(id)` in the edit modal into `"[object Object]"`, which compiles and
   * empties the picker on every invoice that has one.
   *
   * Absent from a LIST row, which is why all three are optional. A screen that
   * reads them off a list gets `undefined`, not a wrong answer.
   */

  /** The deliveries this invoice bills for, sorted by code. */
  goodsReceipts?: GoodsReceiptRef[];
  /** `Dr goods received not invoiced / Cr accounts payable`. */
  journalEntry?: InvoiceJournalEntry | null;
  /** The posted payments allocated here — what `paidAmount` is recomputed from. */
  payments?: PaymentRow[];
}

/** Only what a purchase invoice's receipts panel renders. */
export interface GoodsReceiptRef {
  _id: ObjectId;
  code: string;
  receiptStatus: string;
  receiptDate?: string;
  totalAmount?: number;
}

/** Only what the invoice's entry panel renders. */
export interface InvoiceJournalEntry {
  _id: ObjectId;
  code: string;
  entryStatus: string;
  /**
   * A STRING when a person typed it, `{ ar, en }` when the system wrote it —
   * and an invoice's entry is always the second. Render with `| localized`.
   */
  description?: LocalizedText | string;
  lines: {
    accountId: ObjectId;
    debit?: number;
    credit?: number;
    /** What this one debit or credit is for. Localized like the entry's. */
    description?: LocalizedText | string;
    /**
     * Attached BESIDE `accountId` by `findById`, the way the journal's own
     * detail read does it. An account's name is a `LocalizedText`; typing it
     * as a string is what printed `[object Object]` here.
     */
    account?: { code?: string; name?: LocalizedText | string } | null;
  }[];
}

export interface SalesInvoiceRow extends SoftDeletable, DocumentCurrency {
  code: string;
  partnerId: ObjectId;
  invoiceDate: string;
  dueDate?: string;
  deliveryNoteIds: ObjectId[];
  salesOrderId?: ObjectId | null;
  lines: SalesInvoiceLine[];
  /**
   * Σ of the lines, BEFORE tax. Derived server-side and stripped if sent.
   */
  subtotalAmount: number;
  /**
   * Which rate was applied. Kept for REPORTING, never for maths — the tax
   * return groups by it, and it is what makes "zero-rated" and "nobody typed a
   * figure" two states instead of one blank.
   */
  taxCodeId?: ObjectId | null;
  /**
   * The rate as a PERCENT, **snapshotted** when the invoice was written.
   *
   * Show THIS, never the rate of the code it names: raising 14% to 15% next
   * year re-prices nothing already invoiced, so on an old invoice the two will
   * differ and the invoice is right.
   */
  taxRate?: number;
  /**
   * OUTPUT tax charged to the customer — a LIABILITY owed to the state, never revenue. Crediting it to sales would overstate turnover by the whole of it.
   *
   * Picking a tax code fills this in from `subtotal x rate` and then leaves
   * it alone — the catalogue proposes, the document decides. A rounding
   * convention or a part-exempt line makes the two differ, and what stands
   * here is what was actually billed.
   */
  taxAmount: number;
  /** `subtotal + tax`. Derived. */
  totalAmount: number;
  paidAmount: number;
  invoiceStatus: ErpInvoiceStatus;
  foreignTotalAmount?: number;
  journalEntryId?: ObjectId | null;
  postedAt?: string | null;
  reference?: string;
  notes?: string;
  partner?: InvoicePartner | null;
}

/**
 * How much of a payment settles one invoice.
 *
 * A supplier payment allocates to purchase invoices and operating expenses; a
 * customer receipt to sales invoices — a partner is routinely both in this
 * trade, so pointing at the wrong side is an easy slip and the server refuses
 * it.
 *
 * A payment may be left partly or wholly unallocated: money on account is a
 * real state.
 */
export interface PaymentAllocation {
  purchaseInvoiceId?: ObjectId | null;
  salesInvoiceId?: ObjectId | null;
  /**
   * The operating expense, on a supplier payment.
   *
   * An expense recorded ON CREDIT is a debt exactly as a purchase invoice is,
   * and one cheque routinely settles both — a haulier bills two loads and a
   * demurrage charge. They clear through DIFFERENT payables, though, so the
   * server splits its debit by which one each allocation names.
   *
   * Exactly one of the three ids is set per row.
   */
  expenseId?: ObjectId | null;
  /**
   * WHICH document this allocation settled, attached by the detail endpoint.
   *
   * The allocation stores ids and an amount, so the one sentence a receipt
   * exists to say — "3,000 against SINV-00042" — could not be printed from the
   * document alone. Absent on a list row.
   */
  document?: { kind: 'sales_invoice' | 'purchase_invoice' | 'expense'; code: string | null } | null;
  /**
   * **In the base currency, at the INVOICE's rate** — not the payment's.
   *
   * That is what closes the payable to exactly zero: the invoice credited the
   * account at its own rate, so only a debit at the same rate clears it. The
   * difference against what the cash actually cost becomes an exchange gain or
   * loss, booked to its own account.
   *
   * Derived server-side when `foreignAmount` is sent.
   */
  amount: number;
  /**
   * How much of the invoice's own currency this settles.
   *
   * **Send this rather than `amount` when both documents are foreign.** A base
   * figure alone cannot say "this cheque clears 1,000 of the 1,500 dollars
   * outstanding", because the two documents value a dollar differently.
   */
  foreignAmount?: number;
  notes?: string;
}

export interface PaymentRow extends SoftDeletable, DocumentCurrency {
  code: string;
  direction: PaymentDirection;
  partnerId: ObjectId;
  paymentDate: string;
  /** In the base currency. */
  amount: number;
  method: ErpPaymentMethod;
  /**
   * WHICH till or bank the money moved through.
   *
   * Decides the **cash side of the entry**: the ledger account that treasury
   * account maps to, rather than the one global `receivables.cashAccountId`.
   * Absent is ordinary — every payment keyed before treasury existed has none,
   * and the global account still carries those.
   *
   * A different fact from `method`, which says HOW the money moved. Two cash
   * payments on one day out of two drawers are indistinguishable by method
   * alone, and whoever counts a drawer at closing cannot tell which to expect.
   */
  treasuryAccountId?: ObjectId | null;
  instrumentNo?: string;
  allocations: PaymentAllocation[];
  paymentStatus: PaymentStatus;
  foreignAmount?: number;
  journalEntryId?: ObjectId | null;
  postedAt?: string | null;
  reference?: string;
  notes?: string;
  partner?: InvoicePartner | null;
}

/** A row from `/outstanding` — an invoice with what is still owed on it. */
export interface OutstandingRow {
  _id: ObjectId;
  code: string;
  partnerId: ObjectId;
  invoiceDate: string;
  dueDate?: string;
  totalAmount: number;
  paidAmount: number;
  /** `total − paid`, computed in the database. Always above a piastre. */
  remainingAmount: number;
  currencyCode?: string;
  supplierInvoiceNo?: string;
}

// ── payloads ────────────────────────────────────────────────────────────────

export interface InvoiceLinePayload {
  itemId: ObjectId;
  quantity: number;
  /** Read as a figure in the INVOICE's currency. The server converts it. */
  unitPrice: number;
  notes?: string;
}

export interface PurchaseInvoicePayload {
  supplierInvoiceNo?: string;
  partnerId?: ObjectId;
  invoiceDate?: string;
  dueDate?: string;
  goodsReceiptIds?: ObjectId[];
  lines?: (InvoiceLinePayload & { goodsReceiptId?: ObjectId })[];
  /**
   * Which rate to apply. Send `''` to CLEAR it — **not** `null`, which the
   * server's global `StripNullsPipe` deletes before validation, making it
   * indistinguishable from not mentioning the field. Omitting it leaves the
   * existing code alone.
   *
   * `taxRate` is deliberately absent: the server reads it off the code and
   * snapshots it, the way `subtotalAmount` and `totalAmount` are derived. A
   * client that could type the rate could make it disagree with the code the
   * invoice names.
   */
  taxCodeId?: ObjectId | '';
  /**
   * The amount. Omit it with a `taxCodeId` to have it computed; send both to
   * keep yours.
   *
   * A request that mentions NEITHER changes neither — the tax does not follow
   * a line edit on its own.
   */
  taxAmount?: number;
  foreignTaxAmount?: number;
  currencyCode?: string;
  exchangeRate?: number;
  reference?: string;
  notes?: string;
}

export interface SalesInvoicePayload {
  partnerId?: ObjectId;
  invoiceDate?: string;
  dueDate?: string;
  deliveryNoteIds?: ObjectId[];
  salesOrderId?: ObjectId;
  lines?: (InvoiceLinePayload & { deliveryNoteId?: ObjectId })[];
  /**
   * Which rate to apply. Send `''` to CLEAR it — **not** `null`, which the
   * server's global `StripNullsPipe` deletes before validation, making it
   * indistinguishable from not mentioning the field. Omitting it leaves the
   * existing code alone.
   *
   * `taxRate` is deliberately absent: the server reads it off the code and
   * snapshots it, the way `subtotalAmount` and `totalAmount` are derived. A
   * client that could type the rate could make it disagree with the code the
   * invoice names.
   */
  taxCodeId?: ObjectId | '';
  /**
   * The amount. Omit it with a `taxCodeId` to have it computed; send both to
   * keep yours.
   *
   * A request that mentions NEITHER changes neither — the tax does not follow
   * a line edit on its own.
   */
  taxAmount?: number;
  foreignTaxAmount?: number;
  currencyCode?: string;
  exchangeRate?: number;
  reference?: string;
  notes?: string;
}

export interface PaymentPayload {
  direction?: PaymentDirection;
  partnerId?: ObjectId;
  paymentDate?: string;
  /** Read as a figure in the PAYMENT's currency. The server converts it. */
  amount?: number;
  method?: ErpPaymentMethod;
  /** Which till or bank it moved through — see `PaymentRow`. */
  treasuryAccountId?: ObjectId;
  instrumentNo?: string;
  allocations?: PaymentAllocation[];
  currencyCode?: string;
  exchangeRate?: number;
  reference?: string;
  notes?: string;
}

// ── derived, and mirrored from the server ───────────────────────────────────

/**
 * What is still owed on an invoice.
 *
 * Derived, never stored on the row — the same reason no account stores a
 * balance. `paidAmount` is itself recomputed from the payments, so this follows
 * it down when one is cancelled.
 */
export function remainingOf(
  invoice: Pick<PurchaseInvoiceRow, 'totalAmount' | 'paidAmount'>,
): number {
  return (
    Math.round(
      (Number(invoice.totalAmount ?? 0) - Number(invoice.paidAmount ?? 0)) * 100,
    ) / 100
  );
}

/**
 * Whether an invoice is settled.
 *
 * A piastre of tolerance, deliberately: an invoice paid to the last piastre
 * must not go on reading as outstanding because of a rounding crumb. The
 * server's `/outstanding` pipeline uses the same threshold, and a screen that
 * disagreed would show a row the report had already dropped.
 */
export function isSettled(
  invoice: Pick<PurchaseInvoiceRow, 'totalAmount' | 'paidAmount'>,
): boolean {
  return remainingOf(invoice) <= 0.009;
}

/** Only a draft may be edited; only a draft may be posted. */
export function invoiceIsEditable(
  invoice: Pick<PurchaseInvoiceRow, 'invoiceStatus'> | null | undefined,
): boolean {
  return invoice?.invoiceStatus === 'draft';
}

/**
 * How overdue an invoice is, in days. Negative means not yet due.
 *
 * `null` when it carries no due date, which is ordinary — a factory does not
 * always agree terms — and must render as a dash rather than as zero days
 * overdue.
 */
export function daysOverdue(
  invoice: Pick<OutstandingRow, 'dueDate'>,
  asOf: Date = new Date(),
): number | null {
  if (!invoice.dueDate) return null;
  const due = new Date(invoice.dueDate);
  const ms = asOf.getTime() - due.getTime();
  return Math.floor(ms / 86_400_000);
}

/** The aging buckets an accounts department actually asks for. */
export type AgeBucket = 'current' | '1-30' | '31-60' | '61-90' | '90+';

export function bucketOf(days: number | null): AgeBucket {
  if (days === null || days <= 0) return 'current';
  if (days <= 30) return '1-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

/** The five buckets in reading order, so a table's columns are stable. */
export const AGE_BUCKETS: AgeBucket[] = [
  'current',
  '1-30',
  '31-60',
  '61-90',
  '90+',
];

/**
 * Totals per bucket over a set of outstanding rows.
 *
 * Summed here rather than asked of the server because the server returns the
 * rows anyway and a second endpoint would be a second place the bucket
 * boundaries are defined — and two definitions of "61-90 days" is a report
 * that disagrees with the list beneath it.
 */
export function agingTotals(
  rows: OutstandingRow[],
  asOf: Date = new Date(),
): Record<AgeBucket, number> {
  const totals: Record<AgeBucket, number> = {
    current: 0,
    '1-30': 0,
    '31-60': 0,
    '61-90': 0,
    '90+': 0,
  };
  for (const row of rows) {
    const bucket = bucketOf(daysOverdue(row, asOf));
    totals[bucket] =
      Math.round((totals[bucket] + Number(row.remainingAmount ?? 0)) * 100) /
      100;
  }
  return totals;
}
