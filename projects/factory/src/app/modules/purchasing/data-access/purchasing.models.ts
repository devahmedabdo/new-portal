import { LineItemRef, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Purchasing: partners, purchase orders and goods receipts.
 *
 * ## Three rules that shape every screen here
 *
 * **1. `name` on a partner is a plain string**, not a `LocalizedText`. A company
 * has one name, the one on its commercial register — the same call as
 * `EmployeeRow.name`. Do not build a two-language input for it.
 *
 * **2. The four quantities on a receipt line are three inputs and one derived
 * figure.** `acceptedQuantity` is computed server-side from received less
 * deduction less rejected, and only it enters stock and only it is priced. A
 * form that typed it would let the four disagree invisibly.
 *
 * **3. `receivedQuantity` on an order line is RECOMPUTED, not incremented.** It
 * can go DOWN when a receipt is reversed. A screen that treated it as monotonic
 * — a progress bar that only fills — would be wrong.
 *
 * And the naming trap, for the fourth time in this app: `orderStatus` and
 * `receiptStatus`, **never `status`**, which is the soft-delete column.
 */

// ----- partners ---------------------------------------------------------------

export interface PartnerRow extends SoftDeletable {
  /** `PRT-00001`, generated. A supplied code wins. */
  code: string;
  /** A plain string. A company has one name. */
  name: string;
  /**
   * Independent flags — **both can be true**, and that is the normal case in
   * this trade. A partner with neither is refused by the server.
   */
  isSupplier: boolean;
  isCustomer: boolean;
  /** The duplicate check. Unique among live partners; often absent on a small yard. */
  taxNumber?: string | null;
  commercialRegister?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  paymentTermDays?: number | null;
  /**
   * Recorded, **not enforced** — enforcing it needs a receivable balance, which
   * arrives with sales in phase 7. Do not present it as "available credit".
   */
  creditLimit?: number | null;
  notes?: string | null;
  /** Retires the partner from the pickers while its history stays readable. */
  isActive: boolean;
}

export interface PartnerPayload {
  code?: string;
  name: string;
  isSupplier?: boolean;
  isCustomer?: boolean;
  taxNumber?: string;
  commercialRegister?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  paymentTermDays?: number | null;
  creditLimit?: number | null;
  notes?: string;
  isActive?: boolean;
}

/**
 * A `/partners/lookup` row.
 *
 * The two flags and the payment term ride along so an order form can show the
 * term beside the name and refuse a partner the save would reject, without a
 * second request.
 */
export interface PartnerLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: string;
  isSupplier: boolean;
  isCustomer: boolean;
  paymentTermDays?: number | null;
  [key: string]: unknown;
}

/** A partner with no role is refused — the message says "supplier, customer, or both". */
export function hasRole(partner: Pick<PartnerRow, 'isSupplier' | 'isCustomer'>): boolean {
  return Boolean(partner.isSupplier || partner.isCustomer);
}

// ----- purchase orders --------------------------------------------------------

/**
 * Where an order stands. **Not `status`.**
 *
 * The two receiving states are recomputed from the goods receipts and are never
 * set by a client — which also means they can move BACKWARDS when a receipt is
 * reversed.
 */
export type PurchaseOrderStatus =
  | 'draft'
  | 'approved'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderLine {
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;

  itemId: ObjectId;
  /** Ordered, in the item's BASE unit. */
  quantity: number;
  /**
   * What the buyer typed, and in which unit — "25 tons at 3,150 a ton".
   *
   * The form EDITS this pair, not the base figures beside it: the server
   * derives `quantity` and `unitPrice` from them. Reloading the base ones into
   * the form would show the buyer 25,000 where they typed 25, and saving again
   * would convert an already-converted figure.
   */
  enteredQuantity?: number | null;
  enteredUomId?: ObjectId | null;
  enteredUnitPrice?: number | null;
  /** Per BASE unit, so it multiplies against `quantity` directly. Derived. */
  unitPrice: number;
  /** `quantity * unitPrice`. Derived; never send it. */
  lineTotal: number;
  /**
   * RECOMPUTED from the posted receipts, and it sums the ACCEPTED quantity —
   * not what came off the truck. **It can decrease.**
   */
  receivedQuantity: number;
  notes?: string | null;
}

export interface PurchaseOrderLinePayload {
  itemId: ObjectId;
  /**
   * Still required by the server's schema, and still what it stores when no
   * unit is named. When `enteredUomId` IS named the server overrides it from
   * the entered pair, so sending the typed figure here is harmless.
   */
  quantity: number;
  enteredQuantity?: number;
  enteredUomId?: ObjectId;
  enteredUnitPrice?: number;
  unitPrice: number;
  notes?: string;
}

export interface PurchaseOrderRow extends SoftDeletable {
  code: string;
  partnerId: ObjectId;
  partner?: { _id: ObjectId; code: string; name: string } | null;
  orderDate: string;
  expectedDate?: string | null;
  warehouseId?: ObjectId | null;
  warehouse?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  orderStatus: PurchaseOrderStatus;
  lines: PurchaseOrderLine[];
  totalAmount: number;
  reference?: string | null;
  approvedAt?: string | null;
  approvedBy?: ObjectId | null;
  cancelledAt?: string | null;
  cancelledBy?: ObjectId | null;
  cancellationReason?: string | null;
  notes?: string | null;
}

export interface PurchaseOrderPayload {
  code?: string;
  partnerId: ObjectId;
  orderDate?: string;
  expectedDate?: string;
  warehouseId?: ObjectId;
  lines: PurchaseOrderLinePayload[];
  reference?: string;
  notes?: string;
}

export interface CancelOrderPayload {
  reason?: string;
}

export interface PurchaseOrderEnums {
  statuses: PurchaseOrderStatus[];
}

/** What is on order and not yet delivered, per item. */
export interface OutstandingRow {
  itemId: ObjectId;
  /** Over-delivered lines contribute 0, never a negative. */
  outstanding: number;
  orderCount: number;
}

/** Drafts only: an approved order is what the supplier was told. */
export function orderIsEditable(row: Pick<PurchaseOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft';
}

export function canApproveOrder(row: Pick<PurchaseOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft';
}

/**
 * A cancelled order, or one that has already received something, cannot be
 * cancelled — the material is in the yard.
 */
export function canCancelOrder(
  row: Pick<PurchaseOrderRow, 'orderStatus' | 'lines'>,
): boolean {
  if (row.orderStatus === 'cancelled' || row.orderStatus === 'received') return false;
  const received = (row.lines ?? []).some((line) => line.receivedQuantity > 0);
  return !received;
}

/** Receipts may only be booked against these two. */
export function orderIsReceivable(
  row: Pick<PurchaseOrderRow, 'orderStatus'>,
): boolean {
  return (
    row.orderStatus === 'approved' || row.orderStatus === 'partially_received'
  );
}

/**
 * How much of an order has arrived, as a percentage.
 *
 * **Deliberately NOT clamped at 100.** An over-delivered order is normal here —
 * a load is whatever the weighbridge says — and clamping would hide the
 * variance a buyer needs to see. The bar's own styling should handle >100.
 */
export function orderProgress(row: Pick<PurchaseOrderRow, 'lines'>): number {
  const lines = row.lines ?? [];
  const ordered = lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
  if (!ordered) return 0;
  const received = lines.reduce(
    (sum, line) => sum + (line.receivedQuantity ?? 0),
    0,
  );
  // Multiply before dividing. `(11500 / 20000) * 100` is 57.49999999999999 in
  // binary floating point, so an order exactly 57.5% delivered rounded DOWN to
  // 57 — a figure that is wrong by a whole percent at every half-way mark. The
  // spec caught it.
  return Math.round((received * 100) / ordered);
}

// ----- goods receipts ---------------------------------------------------------

/**
 * Where a receipt stands. **Not `status`.**
 *
 * The stock movement's lifecycle, because posting a receipt IS posting a
 * movement: the draft is the truck on the scale, and a mistake is corrected by
 * reversing — which reverses the movement behind it.
 */
export type GoodsReceiptStatus = 'draft' | 'posted' | 'reversed';

export interface GoodsReceiptLine {
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;

  itemId: ObjectId;
  /** What came off the weighbridge, in the item's BASE unit. Typed. */
  receivedQuantity: number;
  enteredQuantity?: number | null;
  enteredUomId?: ObjectId | null;
  /**
   * Agreed off for moisture or dirt. Typed.
   *
   * **A deduction is not a rejection.** Recovered paper arrives wet as a matter
   * of course and the supplier is paid the dry weight; a rejection is a
   * complaint about the load. The report keeps them apart.
   */
  deductionQuantity: number;
  /** Refused outright. Typed. A reason is required when it is above zero. */
  rejectedQuantity: number;
  rejectionReason?: string | null;
  /**
   * `received − deduction − rejected`. **DERIVED server-side** — the only
   * quantity that enters stock, and the only one that is priced.
   */
  acceptedQuantity: number;
  /** Percentage. What a deduction is argued from. */
  moisture?: number | null;
  /** Per BASE unit. */
  unitPrice: number;
  /** `acceptedQuantity * unitPrice`. Derived. */
  lineTotal: number;
  /** Per line: one truck can carry board for one hall and chemicals for another. */
  warehouseId: ObjectId;
  /** Set by posting, for a tracked item. The start of the trace. */
  lotId?: ObjectId | null;
  /** The supplier's own bale number. Copied onto the lot. */
  supplierLotNo?: string | null;
  notes?: string | null;
}

export interface GoodsReceiptLinePayload {
  itemId: ObjectId;
  receivedQuantity: number;
  enteredQuantity?: number;
  enteredUomId?: ObjectId;
  deductionQuantity?: number;
  rejectedQuantity?: number;
  rejectionReason?: string;
  moisture?: number;
  unitPrice?: number;
  warehouseId: ObjectId;
  supplierLotNo?: string;
  notes?: string;
}

export interface GoodsReceiptRow extends SoftDeletable {
  code: string;
  partnerId: ObjectId;
  partner?: { _id: ObjectId; code: string; name: string } | null;
  /** Optional — a load can arrive against no order, and often does. */
  purchaseOrderId?: ObjectId | null;
  purchaseOrder?: {
    _id: ObjectId;
    code: string;
    orderStatus: PurchaseOrderStatus;
  } | null;
  receiptDate: string;
  receiptStatus: GoodsReceiptStatus;

  // the weighbridge — a scale weighs a TRUCK, so these are on the header
  /**
   * The gate ticket these weights came off, when the load was weighed.
   *
   * When it is set, the six fields below are COPIED from the ticket server-side
   * and anything sent for them is discarded — so the form shows them read-only.
   * Two records of one measurement, free to disagree about the figure a supplier
   * is paid on, is what this replaced.
   */
  weighingTicketId?: ObjectId | null;
  vehicleNo?: string | null;
  driverName?: string | null;
  grossWeight?: number | null;
  tareWeight?: number | null;
  /** `gross − tare`. DERIVED; never send it. */
  netWeight: number;
  weighInAt?: string | null;
  weighOutAt?: string | null;

  lines: GoodsReceiptLine[];
  totalAmount: number;
  reference?: string | null;
  /** The movement this receipt produced. Link it. */
  stockMovementId?: ObjectId | null;
  postedAt?: string | null;
  postedBy?: ObjectId | null;
  reversalMovementId?: ObjectId | null;
  notes?: string | null;
}

export interface GoodsReceiptPayload {
  code?: string;
  partnerId: ObjectId;
  purchaseOrderId?: ObjectId;
  receiptDate?: string;
  /**
   * Cite a gate ticket instead of typing the weights.
   *
   * Sending this makes the server ignore `vehicleNo`, `driverName`,
   * `grossWeight`, `tareWeight` and the two times — they come off the ticket.
   */
  weighingTicketId?: ObjectId;
  vehicleNo?: string;
  driverName?: string;
  grossWeight?: number;
  tareWeight?: number;
  weighInAt?: string;
  weighOutAt?: string;
  /**
   * The load, line by line — and a DRAFT may have none yet.
   *
   * Optional because the gate opens a receipt before the lorry is unloaded: a
   * load of four grades has not been sorted at the barrier, and demanding one
   * item there produced an invented first line somebody then had to correct.
   *
   * The server refuses to POST a receipt with no lines, which is where that
   * rule belongs — a draft changes no balance.
   */
  lines?: GoodsReceiptLinePayload[];
  reference?: string;
  notes?: string;
}

export interface ReverseReceiptPayload {
  date?: string;
  description?: string;
}

export interface GoodsReceiptEnums {
  statuses: GoodsReceiptStatus[];
}

/** A supplier's quality record over a range. */
export interface SupplierQualityRow {
  partnerId: ObjectId;
  received: number;
  /** Routine — recovered paper arrives wet. */
  deducted: number;
  /** A complaint. Kept apart from the deduction for exactly that reason. */
  rejected: number;
  accepted: number;
  value: number;
  receiptCount: number;
  /** Computed server-side. **Do not recompute it** — every screen must agree. */
  rejectionRate: number;
}

export function receiptIsEditable(
  row: Pick<GoodsReceiptRow, 'receiptStatus'>,
): boolean {
  return row.receiptStatus === 'draft';
}

export function canReverseReceipt(
  row: Pick<GoodsReceiptRow, 'receiptStatus'>,
): boolean {
  return row.receiptStatus === 'posted';
}

/**
 * The accepted quantity, for LIVE display as the three inputs change.
 *
 * The server computes the stored value; this mirrors it so the storekeeper sees
 * the figure they are actually deciding. Clamped at zero because an over-typed
 * deduction should read as nothing accepted rather than as a negative — the
 * server refuses the save either way, with `receiptQuantityOverrun`.
 */
export function acceptedOf(line: {
  receivedQuantity?: number | null;
  deductionQuantity?: number | null;
  rejectedQuantity?: number | null;
}): number {
  const received = Number(line.receivedQuantity ?? 0);
  const deduction = Number(line.deductionQuantity ?? 0);
  const rejected = Number(line.rejectedQuantity ?? 0);
  return Math.max(0, Math.round((received - deduction - rejected) * 1000) / 1000);
}

/** Deduction + rejection above what arrived — the save the server will refuse. */
export function isOverrun(line: {
  receivedQuantity?: number | null;
  deductionQuantity?: number | null;
  rejectedQuantity?: number | null;
}): boolean {
  const received = Number(line.receivedQuantity ?? 0);
  const deduction = Number(line.deductionQuantity ?? 0);
  const rejected = Number(line.rejectedQuantity ?? 0);
  return deduction + rejected - received > 0.001;
}

/** `gross − tare`, for live display beside the two weight fields. */
export function netWeightOf(input: {
  grossWeight?: number | null;
  tareWeight?: number | null;
}): number {
  const gross = Number(input.grossWeight ?? 0);
  const tare = Number(input.tareWeight ?? 0);
  if (!gross) return 0;
  return Math.max(0, Math.round((gross - tare) * 1000) / 1000);
}

/**
 * The scale's own resolution, mirrored from the server.
 *
 * A weighbridge reads to the nearest 10–20 kg and an operator apportions a mixed
 * load by eye, so the server allows this much between the net weight and the
 * lines' total. Beyond it the post is refused, so the form should warn at the
 * same threshold rather than a stricter or looser one of its own.
 */
export const WEIGHT_TOLERANCE_KG = 10;

/** How far the lines disagree with the scale. Zero when no weight was taken. */
export function weightGap(
  receipt: { grossWeight?: number | null; tareWeight?: number | null },
  lines: { receivedQuantity?: number | null }[],
): number {
  const net = netWeightOf(receipt);
  if (!net) return 0;
  const total = (lines ?? []).reduce(
    (sum, line) => sum + Number(line.receivedQuantity ?? 0),
    0,
  );
  return Math.round((total - net) * 1000) / 1000;
}

// ----- shared display helpers -------------------------------------------------

export function orderTone(
  status: PurchaseOrderStatus,
): 'neutral' | 'primary' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'approved':
      return 'primary';
    case 'partially_received':
      return 'warning';
    case 'received':
      return 'success';
    case 'cancelled':
      return 'error';
    default:
      return 'neutral';
  }
}

export function receiptTone(
  status: GoodsReceiptStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'posted') return 'success';
  if (status === 'reversed') return 'warning';
  return 'neutral';
}

/** Quantities to three places; money to two. The server rounds to the same. */
export function formatQuantity(value: number | null | undefined): string {
  if (value == null) return '—';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

export function formatMoney(value: number | null | undefined): string {
  if (value == null) return '—';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** A row labelled for the shared deleted-records screen, which renders a `name`. */
export type Labelled<T> = T & { name: string | LocalizedText };
