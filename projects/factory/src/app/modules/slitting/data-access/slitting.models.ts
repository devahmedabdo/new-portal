import { LineItemRef, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Slitting — where a jumbo reel becomes rolls a customer can buy.
 *
 * ## The one arithmetic rule the screens exist to enforce
 *
 * `Σ (width × count) ≤ parentWidth`. Three 900 mm rolls do not come off a
 * 2,200 mm reel, and a form that let somebody try would be a form that reports
 * 2,700 mm of product off 2,200 mm of paper.
 *
 * The screen computes the fit **live**, from the same rule the server enforces,
 * so the operator sees the trim close to zero as they type rather than a 422
 * after they press save.
 *
 * ## The trim is a difference, never an input
 *
 * `parentWidth − Σ(width × count)`, and its weight is
 * `parentWeight − Σ(output weight)`. Nothing anywhere stores it, and nothing
 * asks for it: it is what is left, and the yield is what survived.
 */

export type CuttingOrderStatus = 'draft' | 'posted' | 'reversed';

// ----- the reusable patterns ---------------------------------------------------

export interface CuttingPatternLine {
  /** Millimetres — the unit every slitter in this trade is set in. */
  width: number;
  count: number;
}

export interface CuttingPatternRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  lines: CuttingPatternLine[];
  /** A LABEL for the picker, not a constraint — the order does the checking. */
  designedForWidth?: number | null;
  description?: string | null;
  isActive: boolean;

  /** Derived server-side on a detail read. */
  totalWidth?: number;
  rollCount?: number;
}

export interface CuttingPatternPayload {
  code?: string;
  name: LocalizedText;
  lines: { width: number; count?: number }[];
  designedForWidth?: number | null;
  description?: string;
  isActive?: boolean;
}

// ----- the cuts ----------------------------------------------------------------

export interface CuttingOrderLine {
  itemId: ObjectId;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
  width: number;
  count: number;
  /** The weighed figure, where the mill has scales on the wrap-up. */
  weightPerRoll?: number | null;
  warehouseId?: ObjectId | null;
  /** Written by POSTING — one lot per roll. */
  lotIds?: ObjectId[];
  notes?: string | null;
}

export interface CuttingOrderRow extends SoftDeletable {
  code: string;
  parentLotId: ObjectId;
  parentLot?: {
    _id: ObjectId;
    code: string;
    itemId?: ObjectId;
    width?: number;
    measured?: Record<string, number>;
    qcStatus?: string;
  } | null;
  cuttingPatternId?: ObjectId | null;
  cuttingPattern?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  machineId?: ObjectId | null;
  machine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  cuttingDate: string;
  warehouseId?: ObjectId | null;
  lines: CuttingOrderLine[];
  cuttingStatus: CuttingOrderStatus;
  /** Snapshotted when the cut posts, so a later correction cannot re-yield it. */
  parentWidth?: number | null;
  parentWeight?: number | null;
  issueMovementId?: ObjectId | null;
  receiptMovementId?: ObjectId | null;
  reversalMovementIds?: ObjectId[];
  postedAt?: string | null;
  reversedAt?: string | null;
  notes?: string | null;

  // ---- derived on a detail read; never stored ----
  usedWidth?: number;
  trimWidth?: number;
  outputWeight?: number;
  trimWeight?: number;
  yieldPercent?: number | null;
  rollCount?: number;
}

export interface CuttingOrderPayload {
  code?: string;
  parentLotId: ObjectId;
  cuttingPatternId?: ObjectId;
  machineId?: ObjectId;
  cuttingDate?: string;
  warehouseId?: ObjectId;
  lines: {
    itemId: ObjectId;
    width: number;
    count?: number;
    weightPerRoll?: number | null;
    warehouseId?: ObjectId;
    notes?: string;
  }[];
  notes?: string;
}

export interface CuttingOrderEnums {
  statuses: CuttingOrderStatus[];
}

/** What a pattern would produce off a given reel, before anything is keyed. */
export interface CutPlan {
  patternId: ObjectId;
  code: string;
  parentLotId: ObjectId;
  parentWidth: number;
  parentWeight: number;
  usedWidth: number;
  /** NEGATIVE when it does not fit — more useful than a clamped zero. */
  trimWidth: number;
  fits: boolean;
  lines: {
    width: number;
    count: number;
    weightPerRoll: number;
    totalWeight: number;
  }[];
  outputWeight: number;
  trimWeight: number;
}

/**
 * One millimetre. Below this, two widths are the same width.
 *
 * Mirrors `WIDTH_EPSILON` on the server. Zero would reject a pattern that fits
 * exactly, which is the commonest pattern a mill runs.
 */
export const WIDTH_EPSILON = 1;

/** `Σ (width × count)` — what the pattern takes off the reel. */
export function usedWidthOf(
  lines: { width?: number | null; count?: number | null }[] | undefined,
): number {
  return (lines ?? []).reduce(
    (total, line) => total + (Number(line.width) || 0) * (Number(line.count) || 0),
    0,
  );
}

/** How many rolls come off in total. */
export function rollCountOf(
  lines: { count?: number | null }[] | undefined,
): number {
  return (lines ?? []).reduce((total, line) => total + (Number(line.count) || 0), 0);
}

/**
 * Does the pattern fit the reel?
 *
 * The same comparison the server makes, including the tolerance — a form that
 * used a stricter rule would refuse a save that would have succeeded, and a
 * looser one would promise a save that fails.
 */
export function fitsWidth(usedWidth: number, parentWidth: number): boolean {
  if (!parentWidth) return false;
  return usedWidth <= parentWidth + WIDTH_EPSILON;
}

/** What is left across the reel. Negative means it does not fit, and says so. */
export function trimWidthOf(usedWidth: number, parentWidth: number): number {
  return Math.round((parentWidth - usedWidth) * 100) / 100;
}

/**
 * A roll's weight: the parent's, in proportion to its WIDTH.
 *
 * A slitter cuts the whole length, so 550 mm off a 2,200 mm reel is a quarter of
 * its weight however many such rolls come off. `weighed` wins when the mill has
 * scales on the wrap-up.
 */
export function weightPerRoll(
  line: { width?: number | null; weightPerRoll?: number | null },
  parentWidth: number,
  parentWeight: number,
): number {
  const weighed = Number(line.weightPerRoll);
  if (Number.isFinite(weighed) && weighed > 0) return weighed;
  if (!parentWidth) return 0;
  return Math.round(((parentWeight * (Number(line.width) || 0)) / parentWidth) * 1000) / 1000;
}

/** Everything the rolls weigh together. */
export function outputWeightOf(
  lines: { width?: number | null; count?: number | null; weightPerRoll?: number | null }[]
    | undefined,
  parentWidth: number,
  parentWeight: number,
): number {
  const total = (lines ?? []).reduce(
    (sum, line) =>
      sum + weightPerRoll(line, parentWidth, parentWeight) * (Number(line.count) || 0),
    0,
  );
  return Math.round(total * 1000) / 1000;
}

/** The trim, as weight. A difference — nothing stores it. */
export function trimWeightOf(outputWeight: number, parentWeight: number): number {
  return Math.round((parentWeight - outputWeight) * 1000) / 1000;
}

/** What survived, as a percentage. `null` with nothing to divide by. */
export function yieldPercentOf(
  outputWeight: number,
  parentWeight: number,
): number | null {
  if (!parentWeight) return null;
  return Math.round((outputWeight * 100 * 100) / parentWeight) / 100;
}

/** A reel's width, from its measured actuals or its own column. */
export function parentWidthOf(
  lot: { width?: number | null; measured?: Record<string, number> } | null | undefined,
): number {
  return Number(lot?.measured?.['width'] ?? lot?.width ?? 0);
}

/** Drafts only — a posted cut has issued a reel and created rolls. */
export function cutIsEditable(row: Pick<CuttingOrderRow, 'cuttingStatus'>): boolean {
  return row.cuttingStatus === 'draft';
}

export function canPostCut(row: Pick<CuttingOrderRow, 'cuttingStatus'>): boolean {
  return row.cuttingStatus === 'draft';
}

export function canReverseCut(row: Pick<CuttingOrderRow, 'cuttingStatus'>): boolean {
  return row.cuttingStatus === 'posted';
}

export function cutTone(
  status: CuttingOrderStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'posted') return 'success';
  if (status === 'reversed') return 'warning';
  return 'neutral';
}

/**
 * How a yield reads: good, thin, or bad.
 *
 * Advisory only — nothing refuses a low-yield cut, because a mill takes a wide
 * trim on a damaged edge deliberately. The colour is there so a supervisor
 * scanning the list sees which cuts to ask about.
 */
export function yieldTone(
  percent: number | null | undefined,
): 'neutral' | 'success' | 'warning' | 'error' {
  if (percent == null) return 'neutral';
  if (percent >= 95) return 'success';
  if (percent >= 88) return 'warning';
  return 'error';
}
