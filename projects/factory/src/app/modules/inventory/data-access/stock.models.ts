import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * The stock ledger: movements, lots and the figures read off them.
 *
 * Kept apart from `inventory.models.ts` — that file is master data (what an item
 * IS), this one is transactions (what the factory HAS). They share a module and
 * nothing else.
 *
 * ## The one rule to internalise before using any of this
 *
 * **Nothing on the server stores a quantity on hand.** Stock per item, per
 * warehouse, what is left of a reel, an item's average cost, a balance as of a
 * past date: every one is an aggregation over the movements, computed per
 * request.
 *
 * So the derived fields below (`remainingQuantity`, `stockValue`, `isConsumed`,
 * every field on `StockOnHandRow`) are **not columns**. They cannot be filtered
 * or sorted on, and they must not be cached with a stale window — a cached
 * balance is a stored balance with a TTL, wrong for an unpredictable period and
 * invisible while it is.
 *
 * ## And the naming trap, for the third time in this app
 *
 * `movementStatus` and `qcStatus`, **never `status`** — `status` is the
 * soft-delete column on every ERP record. Renaming one of these in a row type
 * compiles perfectly (the HTTP boundary is `any`) and then reads `undefined`
 * forever: the badge renders a missing translation key, every `can*` guard
 * compares against `undefined` and returns false so the action buttons vanish,
 * and a filter on the wrong name is dropped by the server, which returns *every*
 * row as though no filter were set. Three silent symptoms, one typo. It already
 * shipped once on the payroll screen.
 */

// ----- movements --------------------------------------------------------------

/**
 * Why stock moved. The type decides the accounting counter-account and the
 * directions the lines may use — nothing else.
 */
export type StockMovementType =
  | 'opening'
  | 'receipt'
  | 'issue'
  | 'transfer'
  | 'adjustment'
  | 'production_issue'
  | 'production_receipt'
  | 'waste'
  | 'return_to_supplier'
  | 'delivery'
  /**
   * Back from a customer — **not** a reversal of the delivery.
   *
   * The goods physically came back, usually partly and usually later. Reversing
   * the shipment would rewrite it as never having happened, and a customer who
   * received twelve reels and sent two back is not one who received ten.
   */
  | 'sales_return'
  /**
   * Spare parts leaving the store for a maintenance job.
   *
   * Its own type rather than a plain `issue` because the point of tracking
   * maintenance is knowing what it costs, and a figure buried in general
   * consumption cannot be reported on.
   */
  | 'maintenance_issue';

/** Which way a line moves stock. The quantity is always positive. */
export type StockDirection = 'in' | 'out';

/**
 * Where a movement stands. **Not `status`.**
 *
 * - `draft` — being keyed. Editable, deletable, counts in NO balance.
 * - `posted` — in the ledger. Immutable; PATCH and DELETE both 422.
 * - `reversed` — was posted, then undone. **The row stays and still counts.**
 */
export type StockMovementStatus = 'draft' | 'posted' | 'reversed';

/** What produced the movement — which module, if any. */
/**
 * What caused the movement, mirrored from the server's `StockSource`.
 *
 * `maintenance` was missing here while the server has had it all along, so a
 * maintenance issue arrived as a value this union said could not exist — the
 * quiet half of the row-type trap: nothing errors, the badge renders, and any
 * exhaustive check over the union is wrong without saying so.
 *
 * Everything but `manual` and `reversal` means a DOCUMENT created it, which is
 * what decides whether it may be reversed from the movement screen. See
 * `canReverse`.
 */
export type StockSource =
  | 'manual'
  | 'purchasing'
  | 'production'
  | 'cutting'
  | 'sales'
  | 'maintenance'
  | 'reversal';

/**
 * One item moving into or out of one warehouse.
 *
 * `quantity` is **always the item's base unit**. `enteredQuantity` and
 * `enteredUomId` record what the operator actually typed — "3 tons", "1 reel" —
 * so that when a figure is questioned six months later the answer is "he keyed
 * 1.25 tons" rather than "1,250".
 */
export interface StockMovementLine {
  itemId: ObjectId;
  /** Required for a lot/reel-tracked item, forbidden for an untracked one. */
  lotId?: ObjectId | null;
  warehouseId: ObjectId;
  direction: StockDirection;
  /** Positive, in the item's base unit — the direction carries the sign. */
  quantity: number;
  enteredQuantity?: number | null;
  enteredUomId?: ObjectId | null;
  /**
   * Per base unit, **stamped by the server at posting** and never recomputed.
   *
   * Send it on an `in` line (a receipt states its price); omit it on an `out`
   * line and the server prices the issue at the moving average at that moment.
   * A later purchase at a different price does not re-price an issue already
   * posted — do not recompute this client-side.
   */
  unitCost: number;
  /** `quantity * unitCost`. Derived; never send it. */
  lineValue: number;
  departmentId?: ObjectId | null;
  notes?: string | null;
}

/** A line as the form sends it — the derived halves omitted. */
export interface StockMovementLinePayload {
  itemId: ObjectId;
  lotId?: ObjectId;
  warehouseId: ObjectId;
  direction: StockDirection;
  quantity: number;
  enteredQuantity?: number;
  enteredUomId?: ObjectId;
  unitCost?: number;
  departmentId?: ObjectId;
  notes?: string;
}

export interface StockMovementRow extends SoftDeletable {
  /** `SM-00001`, generated. A supplied code wins. */
  code: string;
  date: string;
  movementType: StockMovementType;
  movementStatus: StockMovementStatus;
  source: StockSource;
  /** The goods receipt / production order behind it, once those modules exist. */
  sourceId?: ObjectId | null;
  /**
   * A STRING when a person typed it, { ar, en } when a module wrote it.
   *
   * Render with | localized. The journal EMBEDS this into the entry it raises,
   * which is why both had to become localized together.
   */
  description: LocalizedText | string;
  reference?: string | null;
  lines: StockMovementLine[];
  /**
   * The movement's money value, summed from its lines.
   *
   * There is deliberately no total quantity beside it: summing kilogrammes of
   * waste paper and litres of size across one document gives a number with no
   * unit and no meaning.
   */
  totalValue: number;
  /** Set when auto-posting is on. Link it — a movement that reached the books should say so. */
  journalEntryId?: ObjectId | null;
  postedAt?: string | null;
  /** Populated on detail only; an id on the list. */
  postedBy?: ObjectId | { _id: ObjectId; name?: string; username?: string } | null;
  /** On the reversing movement: the one it undoes. */
  reversalOf?: ObjectId | null;
  /** On the original: the movement that undid it. */
  reversedBy?: ObjectId | null;
  notes?: string | null;
}

export interface StockMovementPayload {
  code?: string;
  date?: string;
  movementType: StockMovementType;
  description: string;
  reference?: string;
  lines: StockMovementLinePayload[];
  notes?: string;
}

/** A reversal is dated when the mistake was found, not when the original was. */
export interface ReverseMovementPayload {
  date?: string;
  description?: string;
}

export interface StockMovementEnums {
  types: StockMovementType[];
  statuses: StockMovementStatus[];
  directions: StockDirection[];
  sources: StockSource[];
}

/**
 * Which directions each type may use — mirrored from the server's own table so
 * a form can set the direction from the type instead of asking twice and then
 * failing validation.
 *
 * The only types where the user genuinely chooses are `transfer` (which needs
 * both) and `adjustment` (a count corrects either way).
 */
export const MOVEMENT_DIRECTIONS: Record<StockMovementType, StockDirection[]> = {
  opening: ['in'],
  receipt: ['in'],
  production_receipt: ['in'],
  sales_return: ['in'],
  issue: ['out'],
  production_issue: ['out'],
  waste: ['out'],
  return_to_supplier: ['out'],
  delivery: ['out'],
  maintenance_issue: ['out'],
  transfer: ['in', 'out'],
  adjustment: ['in', 'out'],
};

/** A movement is editable only while it is a draft. */
export function isDraft(row: Pick<StockMovementRow, 'movementStatus'>): boolean {
  return row.movementStatus === 'draft';
}

/**
 * Can this movement be reversed HERE?
 *
 * Two conditions, and the second is the one that matters.
 *
 * It must be posted — a draft has changed nothing and a reversed one is
 * already undone.
 *
 * And it must not belong to a DOCUMENT. A movement a goods receipt, a
 * production run or a delivery note created is corrected on that document,
 * because reversing it here moves the stock and nothing else: the receipt goes
 * on saying posted, the purchase order goes on counting the quantity as
 * received, and the receipt can then never be reversed at all — its own
 * *Reverse* calls the same endpoint and is refused with "already reversed".
 * One click, three records disagreeing and a document stuck.
 *
 * The server refuses it now (`movementBelongsToDocument`). This is the screen
 * not offering a button that would definitely fail — the same call the weighing
 * capture modal makes about an unstable reading.
 *
 * `manual` and `reversal` stay reversible: a hand-keyed adjustment has no
 * document above it, and a reversal that was itself a mistake is undone the
 * same way.
 */
export function canReverse(
  row: Pick<StockMovementRow, 'movementStatus' | 'source'>,
): boolean {
  if (row.movementStatus !== 'posted') return false;
  return row.source === 'manual' || row.source === 'reversal';
}

// ----- lots and reels ---------------------------------------------------------

/** `batch` or `reel`, set by the server from the item's own `tracking`. */
export type StockLotType = 'batch' | 'reel';

/**
 * Where a lot stands with quality. **Not `status`.**
 *
 * A `rejected` lot cannot be issued to production but **can** still leave as
 * `waste` or `return_to_supplier` — that is how it gets out of the warehouse.
 */
export type LotQcStatus = 'pending' | 'approved' | 'rejected' | 'hold';

/**
 * What the lot MEASURED — as against `ErpItem.paperSpec`, which is what the
 * product is *supposed* to be.
 *
 * Keeping both is the point: quality control is the comparison of the two, and
 * a customer tolerance of `500 ± 10` is meaningless without an actual to test
 * against. A detail screen should show them side by side.
 */
export interface LotMeasurement {
  grade?: string | null;
  /** Basis weight, g/m². */
  gsm?: number | null;
  /** Millimetres. */
  width?: number | null;
  /** Running metres. */
  length?: number | null;
  diameter?: number | null;
  /** 76 or 152 in most mills. */
  coreDiameter?: number | null;
  /** Percentage. */
  moisture?: number | null;
  /** Bursting factor. */
  bf?: number | null;
  /** Concora medium test. */
  cmt?: number | null;
  brightness?: number | null;
}

export interface StockLotRow extends SoftDeletable {
  /** `LOT-00001` by default; a reel gets its own series, e.g. `JR-2026-00125`. */
  code: string;
  itemId: ObjectId;
  item?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    tracking?: string;
    baseUomId?: ObjectId;
  } | null;
  lotType: StockLotType;
  /**
   * What the parcel weighed when created — immutable, and **not its stock**.
   *
   * A brand-new lot has `initialQuantity: 2850` and `remainingQuantity: 0`,
   * because creating a lot and filling it are two acts. Do not render this as
   * what is on hand.
   */
  initialQuantity: number;
  /** DERIVED from the movements. Not filterable, not sortable. */
  remainingQuantity: number;
  /** DERIVED. */
  stockValue: number;
  /** DERIVED — `remainingQuantity <= 0`. There is no stored `lotStatus`. */
  isConsumed: boolean;
  measured?: LotMeasurement | null;
  warehouseId: ObjectId;
  warehouse?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  location?: string | null;
  qcStatus: LotQcStatus;
  qcDecidedAt?: string | null;
  qcDecidedBy?: ObjectId | null;
  /** The movement that created it — the start of the trace. */
  sourceMovementId?: ObjectId | null;
  /** The lots consumed to make this one. */
  parentLotIds: ObjectId[];
  supplierLotNo?: string | null;
  producedAt?: string | null;
  expiryDate?: string | null;
  barcode?: string | null;
  notes?: string | null;
}

export interface StockLotPayload {
  code?: string;
  itemId: ObjectId;
  initialQuantity: number;
  warehouseId: ObjectId;
  location?: string;
  measured?: LotMeasurement;
  parentLotIds?: ObjectId[];
  supplierLotNo?: string;
  producedAt?: string;
  expiryDate?: string;
  barcode?: string;
  notes?: string;
}

/**
 * PATCH accepts less than POST, and the server strips the rest.
 *
 * `itemId`, `lotType`, `initialQuantity` and `parentLotIds` are what every
 * movement and every trace point at, so they are immutable — a mis-keyed lot is
 * deleted (while unused) and keyed again. `warehouseId` is accepted only while
 * the lot has no movements; after that, location follows transfers.
 */
export interface StockLotUpdatePayload {
  code?: string;
  warehouseId?: ObjectId;
  location?: string;
  measured?: LotMeasurement;
  supplierLotNo?: string;
  producedAt?: string;
  expiryDate?: string;
  barcode?: string;
  notes?: string;
  qcStatus?: LotQcStatus;
}

export interface StockLotEnums {
  types: StockLotType[];
  qcStatuses: LotQcStatus[];
}

/**
 * `GET /stock-lots/:id/trace` — **one hop in each direction**, deliberately.
 *
 * The screen walks the chain, so a pathological ancestry cannot turn one request
 * into unbounded server recursion. Call `/trace` again on a parent to go
 * further back.
 */
export interface LotTrace {
  lot: StockLotRow;
  /** The lots consumed to make it — the backward walk. */
  parents: StockLotRow[];
  /** The lots made from it — the forward walk. */
  children: StockLotRow[];
  /** Every ledger line naming this lot, in date order. */
  movements: StockLedgerRow[];
}

/** A lot has stock and is not rejected — what a picker should offer. */
export function isAvailable(lot: StockLotRow): boolean {
  return lot.remainingQuantity > 0 && lot.qcStatus !== 'rejected';
}

// ----- reports ----------------------------------------------------------------

export interface StockOnHandRow {
  itemId: ObjectId;
  code: string;
  name: LocalizedText;
  type: string;
  tracking: string;
  baseUomId?: ObjectId | null;
  /** Present only when `byWarehouse` was requested. */
  warehouseId?: ObjectId | null;
  warehouseCode?: string | null;
  warehouseName?: LocalizedText | null;
  /** The item's BASE unit — resolve `baseUomId` for the label, never assume kg. */
  quantity: number;
  value: number;
  /** `value / quantity`, guarded against a zero quantity (returns 0, not Infinity). */
  averageCost: number;
  reorderLevel?: number | null;
  /** Computed server-side. An item with no reorder level is never below it. */
  belowReorder: boolean;
}

export interface StockOnHandResult {
  rows: StockOnHandRow[];
  totalValue: number;
}

export interface StockOnHandQuery {
  warehouseId?: ObjectId;
  itemType?: string;
  categoryId?: ObjectId;
  /** The balance AS OF that date. Cheap, because nothing is stored. */
  asOf?: string;
  /** One row per item per warehouse instead of one per item. */
  byWarehouse?: boolean;
  /** Include items that have never moved. Off by default, and usually right. */
  includeZero?: boolean;
  belowReorderOnly?: boolean;
}

/** One line of an item's ledger, with the running balance the server computed. */
export interface StockLedgerRow {
  movementId: ObjectId;
  code: string;
  date: string;
  movementType: StockMovementType;
  movementStatus: StockMovementStatus;
  /** The movement's own — a string when typed, { ar, en } when a module wrote it. */
  description: LocalizedText | string;
  reference?: string | null;
  lotId?: ObjectId | null;
  warehouseId: ObjectId;
  direction: StockDirection;
  quantity: number;
  unitCost: number;
  lineValue: number;
  lineNotes?: string | null;
  /** Running, computed server-side — it starts from `openingBalance`. */
  balance: number;
  /**
   * `false` for a draft.
   *
   * A draft is shown but does not move the running total, and its `balance`
   * repeats the previous row's. Render it distinctly: showing a draft as though
   * it counted is how stock appears before it exists.
   */
  countsInBalance: boolean;
}

export interface ItemLedgerResult {
  item: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    tracking: string;
    baseUomId?: ObjectId | null;
  };
  /**
   * The balance BEFORE `from`.
   *
   * Why the first row's balance is not just its own quantity. A ledger that
   * starts at zero mid-year reads as though the factory had nothing, and every
   * row after it is wrong — render this as a labelled first row.
   */
  openingBalance: number;
  openingValue: number;
  closingBalance: number;
  rows: StockLedgerRow[];
}

export interface ItemLedgerQuery {
  itemId: ObjectId;
  warehouseId?: ObjectId;
  lotId?: ObjectId;
  from?: string;
  to?: string;
  includeDrafts?: boolean;
}

/**
 * What the NEXT issue of an item will be priced at.
 *
 * Once a movement posts, read `line.unitCost` for what an issue actually cost —
 * never this, which has moved on.
 */
export interface StockValuation {
  itemId: ObjectId;
  quantity: number;
  value: number;
  averageCost: number;
}

export interface MovementSummaryRow {
  movementType: StockMovementType;
  /**
   * A raw sum across items and units, so only meaningful when the range is
   * filtered to comparable items. `value` and `count` are always meaningful.
   */
  quantity: number;
  value: number;
  count: number;
}

export interface MovementSummaryResult {
  rows: MovementSummaryRow[];
  totalValue: number;
}

/**
 * A row carrying the `name` the shared deleted-records screen renders.
 *
 * Neither a movement nor a lot HAS a name on the server — a movement is a code
 * and a description, a lot is a code and an item. The shim lives in the API
 * client, and this is its type: mapping the value without widening the type
 * leaves the assignment failing, which is what the first attempt did.
 */
export type Labelled<T> = T & { name: string | LocalizedText };

// ----- shared display helpers -------------------------------------------------

/** Tone for a movement status badge. */
export function movementTone(
  status: StockMovementStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'posted') return 'success';
  if (status === 'reversed') return 'warning';
  return 'neutral';
}

/** Tone for a quality badge. `hold` is a warning, not an error — it is undecided. */
export function qcTone(
  status: LotQcStatus,
): 'neutral' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'rejected':
      return 'error';
    case 'hold':
      return 'warning';
    default:
      return 'neutral';
  }
}

/**
 * Quantities to three places, money to two.
 *
 * The server already rounds to that; re-rounding a quantity to two makes
 * grammes disappear.
 */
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
