import { LineItemRef, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Sales — the agreement, the promise, the despatch, and what comes back.
 *
 * ## The one arithmetic rule the screens must not get wrong
 *
 * `deliveredQuantity` is recomputed by the server, **net of posted returns**, and
 * it can therefore go DOWN. No screen may treat it as monotonic: a progress bar
 * that only ever grows will read an order as complete while two reels sit back
 * in the warehouse.
 *
 * ## Over-delivery is real
 *
 * A reel weighs what it weighs. The bar is clamped at 100%; the **label is not**.
 * Clipping the number would hide the variance the salesman opens this screen for.
 */

// ─────────────────────────── specifications ───────────────────────────

export type ProductSpecStatus = 'draft' | 'active' | 'archived';

/** The four shapes a tolerance takes. Mirrors the server's `ToleranceMode`. */
export type ToleranceMode = 'range' | 'symmetric' | 'minimum' | 'maximum';

export interface ProductSpecLine {
  qualityParameterId: ObjectId;
  toleranceMode: ToleranceMode;
  target?: number | null;
  tolerance?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string | null;
  /** Outside this, the reel is not shippable to this customer. */
  isCritical: boolean;
  notes?: string | null;
}

export interface ProductSpecRow extends SoftDeletable {
  code: string;
  partnerId: ObjectId;
  partner?: { _id: ObjectId; code: string; name: string } | null;
  itemId: ObjectId;
  item?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  /** Server-assigned within one customer/item pair. Never sent. */
  version: number;
  specStatus: ProductSpecStatus;
  effectiveFrom?: string | null;
  /** Absent means open-ended: in force until something succeeds it. */
  effectiveTo?: string | null;
  lines: ProductSpecLine[];
  /** Millimetres, sorted and de-duplicated by the server. */
  widths: number[];
  coreDiameter?: number | null;
  maxRollDiameter?: number | null;
  maxRollWeight?: number | null;
  packing?: string | null;
  marking?: string | null;
  customerReference?: string | null;
  notes?: string | null;
  activatedAt?: string | null;
  activatedBy?: ObjectId | null;
  /** The version this one replaced — how a renegotiation is read. */
  supersedesId?: ObjectId | null;
}

export interface ProductSpecPayload {
  code?: string;
  partnerId: ObjectId;
  itemId: ObjectId;
  lines: Omit<ProductSpecLine, 'isCritical'> & { isCritical?: boolean }[] | any[];
  widths?: number[];
  coreDiameter?: number | null;
  maxRollDiameter?: number | null;
  maxRollWeight?: number | null;
  packing?: string;
  marking?: string;
  customerReference?: string;
  notes?: string;
}

export interface ProductSpecEnums {
  statuses: ProductSpecStatus[];
  toleranceModes: ToleranceMode[];
}

/** What `GET /product-specs/:id/evaluate` answers. Stored nowhere. */
export interface SpecEvaluation {
  specId: ObjectId;
  specCode: string;
  version: number;
  lotId: ObjectId;
  lotCode: string;
  /** Which inspection the readings came from — what a certificate cites. */
  inspectionId?: ObjectId | null;
  inspectionCode?: string | null;
  inspectedAt?: string | null;
  lines: SpecLineVerdict[];
  criticalFailures: number;
  failures: number;
  unmeasured: number;
  lotWidth?: number | null;
  /** `null` where the spec names no widths, or the reel has none recorded. */
  widthAgreed?: boolean | null;
  /** ADVISORY. The gate that refuses a delivery is the lot's `qcStatus`. */
  satisfies: boolean;
}

export interface SpecLineVerdict {
  qualityParameterId: ObjectId;
  parameterCode?: string;
  parameterName?: LocalizedText;
  /** What the laboratory recorded. `null` means the test was never run. */
  value: number | null;
  verdict: 'pass' | 'fail' | 'not_measured';
  isCritical: boolean;
  toleranceMode: ToleranceMode;
  target?: number | null;
  tolerance?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string | null;
}

// ─────────────────────────── orders ───────────────────────────

export type SalesOrderStatus =
  | 'draft'
  | 'approved'
  | 'partially_delivered'
  | 'delivered'
  | 'cancelled';

export interface SalesOrderLine {
  /**
   * What the customer was actually quoted, when the document is not in the base
   * currency.
   *
   * **This is the figure to load back into an editor**, never `unitPrice` — that
   * one is already converted, and re-sending it would multiply the document by
   * the rate a second time.
   */
  foreignUnitPrice?: number;
  foreignLineTotal?: number;

  itemId: ObjectId;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
  quantity: number;
  enteredQuantity?: number | null;
  enteredUomId?: ObjectId | null;
  unitPrice: number;
  lineTotal: number;
  /** Millimetres. A requirement, not a description. */
  width?: number | null;
  /** Recomputed NET of returns — it goes down. Never sent. */
  deliveredQuantity: number;
  requiredDate?: string | null;
  notes?: string | null;
}

export interface SalesOrderRow extends SoftDeletable {
  /**
   * What the document is priced in. **Absent means the base currency**, which
   * is the ordinary case — do not default it to a code.
   */
  currencyCode?: string;
  /** The rate used, copied at write time. Never recalculated: an approved order is a commitment at a price. */
  exchangeRate?: number;
  exchangeRateSource?: string;
  exchangeRateDate?: string;
  /** The total in the customer's own currency. Display only. */
  foreignTotalAmount?: number;

  code: string;
  partnerId: ObjectId;
  partner?: { _id: ObjectId; code: string; name: string } | null;
  orderDate: string;
  requiredDate?: string | null;
  warehouseId?: ObjectId | null;
  warehouse?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  orderStatus: SalesOrderStatus;
  lines: SalesOrderLine[];
  totalAmount: number;
  reference?: string | null;
  deliveryTerms?: string | null;
  paymentTerms?: string | null;
  approvedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  notes?: string | null;
}

export interface SalesOrderPayload {
  /** Omit for a base-currency document. Line prices are read in THIS currency. */
  currencyCode?: string;
  /** An override. Omitted, the server resolves the published rate for the date. */
  exchangeRate?: number;
  code?: string;
  partnerId: ObjectId;
  orderDate?: string;
  requiredDate?: string;
  warehouseId?: ObjectId;
  lines: {
    itemId: ObjectId;
    quantity: number;
    enteredQuantity?: number | null;
    enteredUomId?: ObjectId;
    unitPrice: number;
    width?: number | null;
    requiredDate?: string;
    notes?: string;
  }[];
  reference?: string;
  deliveryTerms?: string;
  paymentTerms?: string;
  notes?: string;
}

export interface SalesOrderEnums {
  statuses: SalesOrderStatus[];
}

/** `GET /sales-orders/:id/requirement` — what must still be found or made. */
export interface OrderRequirement {
  orderId: ObjectId;
  code: string;
  partnerId: ObjectId;
  orderStatus: SalesOrderStatus;
  orderDate: string;
  requiredDate?: string | null;
  lines: RequirementLine[];
  totalOutstanding: number;
  totalToProduce: number;
}

export interface RequirementLine {
  lineIndex: number;
  itemId: ObjectId;
  width?: number | null;
  ordered: number;
  delivered: number;
  outstanding: number;
  onHand: number;
  /**
   * Naive on purpose: this ERP has no allocation table, so two orders for the
   * same grade both see the same tonnage. Label it as a projection.
   */
  toProduce: number;
  specId?: ObjectId | null;
  specCode?: string | null;
  specVersion?: number | null;
  specWidths: number[];
}

/** `GET /sales-orders/:id/candidates` — which reels could serve one line. */
export interface OrderCandidates {
  orderId: ObjectId;
  lineIndex: number;
  itemId: ObjectId;
  wantedWidth?: number | null;
  outstanding: number;
  specId?: ObjectId | null;
  specCode?: string | null;
  lots: CandidateLot[];
  availableTotal: number;
}

export interface CandidateLot {
  lotId: ObjectId;
  code: string;
  remaining: number;
  qcStatus: string;
  width?: number | null;
  producedAt?: string | null;
  warehouseId: ObjectId;
  /** `null` where the line names no width, or the reel has none recorded. */
  widthMatches?: boolean | null;
  /** `null` where the customer has no specification on record. */
  satisfiesSpec?: boolean | null;
  criticalFailures?: number | null;
  unmeasured?: number | null;
}

// ─────────────────────────── despatch ───────────────────────────

export type DeliveryNoteStatus = 'draft' | 'posted' | 'reversed';

export interface DeliveryNoteLine {
  /**
   * What the customer was actually quoted, when the document is not in the base
   * currency.
   *
   * **This is the figure to load back into an editor**, never `unitPrice` — that
   * one is already converted, and re-sending it would multiply the document by
   * the rate a second time.
   */
  foreignUnitPrice?: number;
  foreignLineTotal?: number;

  itemId: ObjectId;
  /** Required for a tracked item — the ledger's rule, not the schema's. */
  lotId?: ObjectId | null;
  quantity: number;
  unitPrice?: number | null;
  lineTotal: number;
  /** Which line of the ORDER this serves. */
  salesOrderLineIndex?: number | null;
  warehouseId?: ObjectId | null;
  notes?: string | null;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
}

export interface DeliveryNoteRow extends SoftDeletable {
  /**
   * What the document is priced in. **Absent means the base currency**, which
   * is the ordinary case — do not default it to a code.
   */
  currencyCode?: string;
  /** The rate used, copied at write time. Inherited CURRENCY, own RATE — a despatch is priced on the day it left, so goods ordered in January and shipped in March are worth more in pounds. */
  exchangeRate?: number;
  exchangeRateSource?: string;
  exchangeRateDate?: string;
  /** The total in the customer's own currency. Display only. */
  foreignTotalAmount?: number;

  code: string;
  partnerId: ObjectId;
  partner?: { _id: ObjectId; code: string; name: string } | null;
  salesOrderId?: ObjectId | null;
  salesOrder?: { _id: ObjectId; code: string; orderStatus: string } | null;
  deliveryDate: string;
  deliveryStatus: DeliveryNoteStatus;
  warehouseId?: ObjectId | null;
  warehouse?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  vehicleNo?: string | null;
  driverName?: string | null;
  carrier?: string | null;
  grossWeight?: number | null;
  tareWeight?: number | null;
  /** Derived from the two weighings. Never sent. */
  netWeight: number;
  weighInAt?: string | null;
  weighOutAt?: string | null;
  lines: DeliveryNoteLine[];
  totalAmount: number;
  deliveryAddress?: string | null;
  receivedByName?: string | null;
  receivedAt?: string | null;
  stockMovementId?: ObjectId | null;
  postedAt?: string | null;
  reversalMovementId?: ObjectId | null;
  reversedAt?: string | null;
  notes?: string | null;
}

export interface DeliveryNotePayload {
  /** Omit for a base-currency document. Line prices are read in THIS currency. */
  currencyCode?: string;
  /** An override. Omitted, the server resolves the published rate for the date. */
  exchangeRate?: number;
  code?: string;
  partnerId: ObjectId;
  salesOrderId?: ObjectId;
  deliveryDate?: string;
  warehouseId?: ObjectId;
  vehicleNo?: string;
  driverName?: string;
  carrier?: string;
  grossWeight?: number | null;
  tareWeight?: number | null;
  lines: {
    itemId: ObjectId;
    lotId?: ObjectId;
    quantity: number;
    unitPrice?: number | null;
    salesOrderLineIndex?: number;
    warehouseId?: ObjectId;
    notes?: string;
  }[];
  deliveryAddress?: string;
  receivedByName?: string;
  notes?: string;
}

export interface DeliveryNoteEnums {
  statuses: DeliveryNoteStatus[];
}

// ─────────────────────────── returns ───────────────────────────

export type SalesReturnStatus = 'draft' | 'posted' | 'reversed';

export type ReturnDisposition = 'restock' | 'repulp' | 'scrap';

export interface SalesReturnLine {
  itemId: ObjectId;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
  /** The reel that shipped, where identifiable. A new lot is made otherwise. */
  lotId?: ObjectId | null;
  quantity: number;
  unitPrice?: number | null;
  lineTotal: number;
  /** Which line of the DELIVERY NOTE — not of the order. */
  deliveryNoteLineIndex?: number | null;
  warehouseId?: ObjectId | null;
  notes?: string | null;
}

export interface SalesReturnRow extends SoftDeletable {
  code: string;
  partnerId: ObjectId;
  partner?: { _id: ObjectId; code: string; name: string } | null;
  deliveryNoteId?: ObjectId | null;
  deliveryNote?: { _id: ObjectId; code: string; deliveryDate: string } | null;
  salesOrderId?: ObjectId | null;
  salesOrder?: { _id: ObjectId; code: string } | null;
  returnDate: string;
  returnStatus: SalesReturnStatus;
  /** Required. Nobody returns paper for no reason. */
  reason: string;
  disposition: ReturnDisposition;
  warehouseId?: ObjectId | null;
  lines: SalesReturnLine[];
  totalAmount: number;
  vehicleNo?: string | null;
  driverName?: string | null;
  stockMovementId?: ObjectId | null;
  /** Set only when the disposition is `scrap`. */
  wasteMovementId?: ObjectId | null;
  postedAt?: string | null;
  reversalMovementIds?: ObjectId[];
  reversedAt?: string | null;
  notes?: string | null;
}

export interface SalesReturnPayload {
  code?: string;
  partnerId: ObjectId;
  deliveryNoteId?: ObjectId;
  returnDate?: string;
  reason: string;
  disposition?: ReturnDisposition;
  warehouseId?: ObjectId;
  lines: {
    itemId: ObjectId;
    lotId?: ObjectId;
    quantity: number;
    unitPrice?: number | null;
    deliveryNoteLineIndex?: number;
    warehouseId?: ObjectId;
    notes?: string;
  }[];
  vehicleNo?: string;
  driverName?: string;
  notes?: string;
}

export interface SalesReturnEnums {
  statuses: SalesReturnStatus[];
  dispositions: ReturnDisposition[];
}

// ─────────────────────────── the arithmetic the screens mirror ───────────────

/**
 * The weighbridge's resolution, in kilogrammes.
 *
 * The server's `WEIGHT_TOLERANCE_KG`, copied exactly — a stricter figure here
 * would warn about a load that posts cleanly, and a looser one would stay quiet
 * about a load that will be refused.
 */
export const WEIGHT_TOLERANCE_KG = 10;

/** One millimetre — the slitter's tolerance, so the two cannot disagree. */
export const WIDTH_EPSILON = 1;

/** `gross − tare`. Zero where either weighing is missing. */
export function netWeightOf(
  gross: number | null | undefined,
  tare: number | null | undefined,
): number {
  const g = Number(gross) || 0;
  const t = Number(tare) || 0;
  if (!g && !t) return 0;
  return Math.round((g - t) * 1000) / 1000;
}

/** What the lines say the lorry is carrying — the independent measurement. */
export function linesTotalOf(
  lines: { quantity?: number | null }[] | undefined,
): number {
  return (
    Math.round(
      (lines ?? []).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0) *
        1000,
    ) / 1000
  );
}

/**
 * Do the two measurements of one load agree?
 *
 * `null` where no weight was taken — the server skips the check entirely there,
 * because a pallet of sheets is counted rather than weighed, and a screen that
 * warned would be warning about the normal case.
 */
export function weighbridgeAgrees(
  netWeight: number,
  linesTotal: number,
): boolean | null {
  if (!netWeight) return null;
  return Math.abs(linesTotal - netWeight) <= WEIGHT_TOLERANCE_KG;
}

/** A tare above the gross is two numbers the wrong way round. */
export function tareAboveGross(
  gross: number | null | undefined,
  tare: number | null | undefined,
): boolean {
  const g = Number(gross) || 0;
  const t = Number(tare) || 0;
  return Boolean(g || t) && t > g;
}

/** What a line still owes. Never negative. */
export function outstandingOf(line: {
  quantity?: number | null;
  deliveredQuantity?: number | null;
}): number {
  const owed =
    (Number(line.quantity) || 0) - (Number(line.deliveredQuantity) || 0);
  return Math.round(Math.max(0, owed) * 1000) / 1000;
}

/**
 * Progress as a percentage.
 *
 * **Not clamped.** Over-delivery is real and the number must show it; the BAR is
 * clamped where it is drawn, the label is not.
 */
export function progressOf(line: {
  quantity?: number | null;
  deliveredQuantity?: number | null;
}): number {
  const ordered = Number(line.quantity) || 0;
  if (!ordered) return 0;
  return Math.round(((Number(line.deliveredQuantity) || 0) * 100 * 10) / ordered) / 10;
}

/** True where a line has had more than it asked for. Worth flagging, not fixing. */
export function isOverDelivered(line: {
  quantity?: number | null;
  deliveredQuantity?: number | null;
}): boolean {
  return (Number(line.deliveredQuantity) || 0) > (Number(line.quantity) || 0);
}

/** Which bounds a tolerance mode needs filled in to be a test at all. */
export function requiredBoundsFor(mode: ToleranceMode): string[] {
  switch (mode) {
    case 'symmetric':
      return ['target', 'tolerance'];
    case 'range':
      return ['minValue', 'maxValue'];
    case 'minimum':
      return ['minValue'];
    case 'maximum':
      return ['maxValue'];
    default:
      return [];
  }
}

/**
 * A tolerance with no bounds is a test that can never fail.
 *
 * The server refuses it (`specBoundsRequired`); showing it live means the
 * operator is told which field is missing rather than which request failed.
 */
export function missingBounds(line: {
  toleranceMode?: ToleranceMode | null;
  [key: string]: unknown;
}): string[] {
  if (!line.toleranceMode) return [];
  return requiredBoundsFor(line.toleranceMode).filter(
    (field) => line[field] === undefined || line[field] === null || line[field] === '',
  );
}

/** `120 ± 5`, `6 – 9`, `≥ 22`, `≤ 12` — how a bound prints on a spec sheet. */
export function boundLabel(line: {
  toleranceMode?: ToleranceMode | null;
  target?: number | null;
  tolerance?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string | null;
}): string {
  const unit = line.unit ? ` ${line.unit}` : '';
  switch (line.toleranceMode) {
    case 'symmetric':
      return `${line.target ?? '—'} ± ${line.tolerance ?? '—'}${unit}`;
    case 'range':
      return `${line.minValue ?? '—'} – ${line.maxValue ?? '—'}${unit}`;
    case 'minimum':
      return `≥ ${line.minValue ?? '—'}${unit}`;
    case 'maximum':
      return `≤ ${line.maxValue ?? '—'}${unit}`;
    default:
      return '—';
  }
}

// ─────────────────────────── guards and tones ───────────────────────────

/** Drafts only — an active specification is superseded, never edited. */
export function specIsEditable(row: Pick<ProductSpecRow, 'specStatus'>): boolean {
  return row.specStatus === 'draft';
}

export function canActivateSpec(row: Pick<ProductSpecRow, 'specStatus'>): boolean {
  return row.specStatus === 'draft';
}

/** A new version is drawn from something already in force. */
export function canVersionSpec(row: Pick<ProductSpecRow, 'specStatus'>): boolean {
  return row.specStatus !== 'draft';
}

export function specTone(
  status: ProductSpecStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'active') return 'success';
  if (status === 'archived') return 'warning';
  return 'neutral';
}

/** Drafts only — an approved order's correction is cancel-and-re-issue. */
export function orderIsEditable(row: Pick<SalesOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft';
}

export function canApproveOrder(row: Pick<SalesOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft';
}

/** Cancelling is refused once anything has shipped — the server says so too. */
export function canCancelOrder(row: Pick<SalesOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft' || row.orderStatus === 'approved';
}

export function orderTone(
  status: SalesOrderStatus,
): 'neutral' | 'primary' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'approved':
      return 'primary';
    case 'partially_delivered':
      return 'warning';
    case 'delivered':
      return 'success';
    case 'cancelled':
      return 'error';
    default:
      return 'neutral';
  }
}

export function noteIsEditable(
  row: Pick<DeliveryNoteRow, 'deliveryStatus'>,
): boolean {
  return row.deliveryStatus === 'draft';
}

export function canPostNote(row: Pick<DeliveryNoteRow, 'deliveryStatus'>): boolean {
  return row.deliveryStatus === 'draft';
}

export function canReverseNote(
  row: Pick<DeliveryNoteRow, 'deliveryStatus'>,
): boolean {
  return row.deliveryStatus === 'posted';
}

export function noteTone(
  status: DeliveryNoteStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'posted') return 'success';
  if (status === 'reversed') return 'warning';
  return 'neutral';
}

export function returnIsEditable(
  row: Pick<SalesReturnRow, 'returnStatus'>,
): boolean {
  return row.returnStatus === 'draft';
}

export function canPostReturn(row: Pick<SalesReturnRow, 'returnStatus'>): boolean {
  return row.returnStatus === 'draft';
}

export function canReverseReturn(
  row: Pick<SalesReturnRow, 'returnStatus'>,
): boolean {
  return row.returnStatus === 'posted';
}

export function returnTone(
  status: SalesReturnStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'posted') return 'success';
  if (status === 'reversed') return 'warning';
  return 'neutral';
}

/**
 * How a disposition reads.
 *
 * `scrap` is the destructive one — it writes the stock in and then off — so it
 * is the only one coloured as a loss.
 */
export function dispositionTone(
  disposition: ReturnDisposition,
): 'neutral' | 'success' | 'warning' | 'error' {
  if (disposition === 'restock') return 'success';
  if (disposition === 'repulp') return 'warning';
  if (disposition === 'scrap') return 'error';
  return 'neutral';
}

/**
 * How a verdict reads on the evaluation panel.
 *
 * `not_measured` is NEUTRAL, deliberately: it is neither a pass nor a fail, and
 * colouring it as either would state something the laboratory never said.
 */
export function verdictTone(
  verdict: SpecLineVerdict['verdict'],
): 'neutral' | 'success' | 'error' {
  if (verdict === 'pass') return 'success';
  if (verdict === 'fail') return 'error';
  return 'neutral';
}
