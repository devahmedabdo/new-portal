import { LineItemRef, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';
import {
  MeasurementType,
  StageMeasurement,
} from '../../manufacturing/data-access/manufacturing.models';

/**
 * Production execution — the order, and the runs against it.
 *
 * ## The idea this area rests on
 *
 * **The run form is generated, not written.** A run belongs to a stage, and the
 * stage declares what it consumes, produces, wastes and measures. `GET
 * /production-runs/:id/sheet` returns the run *with* that declaration, and the
 * screen renders from it. A per-stage template would throw away the whole point
 * of phase 3.
 *
 * ## Two rules that look alike and are opposites
 *
 * - **A stage measurement's `min`/`max` WARNS.** A drying temperature of 300
 *   posts; refusing it would lose the reading of a machine misbehaving. Quality
 *   parameters are the bounds that reject.
 * - **A reversed run drops out of the order's totals entirely**, unlike a
 *   reversed *movement*, which must be counted with its original. A run is a
 *   source document; the netting happens in the ledger, on its own side.
 */

// ----- production orders ------------------------------------------------------

export type ProductionOrderStatus =
  | 'draft'
  | 'released'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface ProductionOrderRow extends SoftDeletable {
  /** `PRO-` — not `PO-`, which is the purchase order. */
  code: string;
  productId: ObjectId;
  product?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    baseUomId?: ObjectId;
  } | null;
  /**
   * Resolved from the product's active recipe **on `orderDate`** — never "the
   * newest". `null` is legitimate: a trial or repair job has no formula.
   */
  recipeId?: ObjectId | null;
  recipeVersion?: number | null;
  recipe?: { _id: ObjectId; code: string; name: LocalizedText; version: number } | null;
  productionLineId: ObjectId;
  productionLine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  /** In the product's base unit. */
  targetQuantity: number;
  grade?: string | null;
  targetGsm?: number | null;
  targetWidth?: number | null;
  orderDate: string;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  shiftId?: ObjectId | null;
  warehouseId?: ObjectId | null;
  operatorIds: ObjectId[];
  orderStatus: ProductionOrderStatus;
  /**
   * **Recomputed from the posted runs, never sent.** It goes DOWN when a run
   * reverses, which is what makes it self-healing without transactions.
   */
  producedQuantity: number;
  /** Reported apart from production, because it prices differently. */
  wasteQuantity: number;
  releasedAt?: string | null;
  completedAt?: string | null;
  notes?: string | null;
}

export interface ProductionOrderPayload {
  code?: string;
  productId: ObjectId;
  productionLineId: ObjectId;
  targetQuantity: number;
  recipeId?: ObjectId;
  orderDate?: string;
  plannedStart?: string;
  plannedEnd?: string;
  shiftId?: ObjectId;
  warehouseId?: ObjectId;
  operatorIds?: ObjectId[];
  grade?: string;
  targetGsm?: number | null;
  targetWidth?: number | null;
  notes?: string;
}

export interface ProductionOrderEnums {
  statuses: ProductionOrderStatus[];
}

/** The recipe scaled to an order's target — computed server-side. */
export interface ProductionPlan {
  recipeId: ObjectId;
  code: string;
  version: number;
  targetQuantity: number;
  factor: number;
  lines: {
    itemId?: ObjectId | null;
    label?: string | null;
    lineType: string;
    quantity: number;
    sharePercent?: number | null;
    plannedQuantity: number;
  }[];
  expectedYieldPercent: number | null;
  expectedWastePercent: number | null;
  plannedWater: number | null;
}

/** Drafts only — a released order is what the line was told to make. */
export function orderIsEditable(row: Pick<ProductionOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft';
}

export function canReleaseOrder(row: Pick<ProductionOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'draft';
}

/** Refused once anything is produced — the reels are already in the warehouse. */
export function canCancelOrder(
  row: Pick<ProductionOrderRow, 'orderStatus' | 'producedQuantity'>,
): boolean {
  return row.orderStatus !== 'cancelled' && Number(row.producedQuantity) <= 0;
}

/** A run may only be posted against these two. Mirrors the server's list. */
export function orderIsRunnable(row: Pick<ProductionOrderRow, 'orderStatus'>): boolean {
  return row.orderStatus === 'released' || row.orderStatus === 'in_progress';
}

/**
 * How far along the order is, as a percentage.
 *
 * Integer arithmetic before the divide: `(24000 / 100000) * 100` is
 * 24.000000000000004, and the same shape of expression once turned a 57.5%
 * receipt into 57%.
 */
export function orderProgress(
  row: Pick<ProductionOrderRow, 'targetQuantity' | 'producedQuantity'>,
): number {
  const target = Number(row.targetQuantity) || 0;
  if (target <= 0) return 0;
  return Math.round((Number(row.producedQuantity) * 100) / target);
}

/** Over-produced. Shown, not hidden — a planner opens this screen to see it. */
export function isOverProduced(
  row: Pick<ProductionOrderRow, 'targetQuantity' | 'producedQuantity'>,
): boolean {
  return Number(row.producedQuantity) > Number(row.targetQuantity);
}

/** The bar is clamped; the LABEL is not. Clamping the number hides the variance. */
export function progressBarWidth(
  row: Pick<ProductionOrderRow, 'targetQuantity' | 'producedQuantity'>,
): number {
  return Math.min(100, orderProgress(row));
}

export function orderTone(
  status: ProductionOrderStatus,
): 'neutral' | 'primary' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'released':
      return 'primary';
    case 'in_progress':
      return 'warning';
    case 'completed':
      return 'success';
    case 'cancelled':
      return 'error';
    default:
      return 'neutral';
  }
}

// ----- production runs --------------------------------------------------------

export type ProductionRunStatus = 'draft' | 'posted' | 'reversed';

export interface ProductionRunInput {
  itemId: ObjectId;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
  /** Required on a tracked item — and what makes the output's ancestry real. */
  lotId?: ObjectId | null;
  quantity: number;
  warehouseId?: ObjectId | null;
  notes?: string | null;
}

export interface ProductionRunOutput {
  itemId: ObjectId;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
  quantity: number;
  warehouseId?: ObjectId | null;
  /** The number the mill's labeller printed. Left empty, one is generated. */
  lotCode?: string | null;
  /** Written by POSTING — a reel does not exist until it has been made. */
  lotId?: ObjectId | null;
  /** Per REEL, not per run: two reels have two sets of readings. */
  measured?: Record<string, number>;
  notes?: string | null;
}

export interface ProductionRunWaste {
  wasteTypeId: ObjectId;
  /** Attached by the DETAIL read, beside the untouched `itemId`. See `LineItemRef`. */
  item?: LineItemRef | null;
  /** Attached by the DETAIL read: broke and trim are the distinction this row exists to make. */
  wasteType?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  quantity: number;
  /** Copied from the waste type by the server. Never sent. */
  itemId?: ObjectId | null;
  lotId?: ObjectId | null;
  warehouseId?: ObjectId | null;
  reason?: string | null;
}

export interface ProductionRunRow extends SoftDeletable {
  code: string;
  productionOrderId: ObjectId;
  productionOrder?: {
    _id: ObjectId;
    code: string;
    productId?: ObjectId;
    targetQuantity?: number;
    /** Scopes the machine picker — the server refuses a machine off this line. */
    productionLineId?: ObjectId;
  } | null;
  productionStageId: ObjectId;
  productionStage?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    sequence: number;
    measurements?: StageMeasurement[];
  } | null;
  machineId?: ObjectId | null;
  machine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  operatorIds: ObjectId[];
  startedAt: string;
  endedAt?: string | null;
  /** Keyed by the STAGE's declared measurement keys. */
  measurements: Record<string, unknown>;
  inputs: ProductionRunInput[];
  outputs: ProductionRunOutput[];
  wastes: ProductionRunWaste[];
  runStatus: ProductionRunStatus;
  issueMovementId?: ObjectId | null;
  receiptMovementId?: ObjectId | null;
  reversalMovementIds?: ObjectId[];
  postedAt?: string | null;
  reversedAt?: string | null;
  notes?: string | null;
}

export interface ProductionRunPayload {
  code?: string;
  productionOrderId: ObjectId;
  productionStageId: ObjectId;
  machineId?: ObjectId;
  operatorIds?: ObjectId[];
  startedAt?: string;
  endedAt?: string;
  measurements?: Record<string, unknown>;
  inputs?: {
    itemId: ObjectId;
    lotId?: ObjectId;
    quantity: number;
    warehouseId?: ObjectId;
    notes?: string;
  }[];
  outputs?: {
    itemId: ObjectId;
    quantity: number;
    warehouseId?: ObjectId;
    lotCode?: string;
    measured?: Record<string, number>;
    notes?: string;
  }[];
  /** Only the type and the quantity: the recovery item belongs to the type. */
  wastes?: {
    wasteTypeId: ObjectId;
    quantity: number;
    warehouseId?: ObjectId;
    reason?: string;
  }[];
  notes?: string;
}

export interface ProductionRunEnums {
  statuses: ProductionRunStatus[];
}

/**
 * The run together with the stage that shapes it.
 *
 * One call because the client cannot render the sheet without the declaration,
 * and fetching them separately is two round trips to draw one form.
 */
export interface ProductionRunSheet {
  run: ProductionRunRow;
  stage: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    sequence: number;
    consumesInput: boolean;
    producesOutput: boolean;
    producesWaste: boolean;
    isQualityCheckpoint: boolean;
    measurements: StageMeasurement[];
  };
}

/** A posted run has moved stock. Offer Reverse, never Edit. */
export function runIsEditable(row: Pick<ProductionRunRow, 'runStatus'>): boolean {
  return row.runStatus === 'draft';
}

export function canPostRun(row: Pick<ProductionRunRow, 'runStatus'>): boolean {
  return row.runStatus === 'draft';
}

export function canReverseRun(row: Pick<ProductionRunRow, 'runStatus'>): boolean {
  return row.runStatus === 'posted';
}

export function runTone(
  status: ProductionRunStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'posted') return 'success';
  if (status === 'reversed') return 'warning';
  return 'neutral';
}

/**
 * Is a reading outside the band the stage declared?
 *
 * **A warning, never a block.** The server posts it: a drying temperature of 300
 * is a real reading of a machine misbehaving, and refusing to record it loses
 * the diagnosis. The screen colours it; it must not disable the Post button.
 */
export function isOutOfBand(
  spec: Pick<StageMeasurement, 'dataType' | 'min' | 'max'>,
  value: unknown,
): boolean {
  if (spec.dataType !== 'number') return false;
  const parsed = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(parsed)) {
    return false;
  }
  if (spec.min != null && parsed < Number(spec.min)) return true;
  if (spec.max != null && parsed > Number(spec.max)) return true;
  return false;
}

/**
 * Everything the server refuses at POST, checked here so the button can say why.
 *
 * Deliberately does NOT include the band — see `isOutOfBand`. Mirrors
 * `assertMeasurements` on the server; a rule here that the server does not have
 * would block a save that would have succeeded.
 */
export function measurementProblems(
  declared: StageMeasurement[],
  recorded: Record<string, unknown>,
): { key: string; problem: 'required' | 'unknown' | 'notANumber' | 'notAnOption' }[] {
  const problems: {
    key: string;
    problem: 'required' | 'unknown' | 'notANumber' | 'notAnOption';
  }[] = [];
  const byKey = new Map(declared.map((m) => [m.key, m]));

  for (const key of Object.keys(recorded ?? {})) {
    if (!byKey.has(key)) problems.push({ key, problem: 'unknown' });
  }

  for (const spec of declared) {
    const value = (recorded ?? {})[spec.key];
    const missing = value === undefined || value === null || value === '';

    if (spec.required && missing) {
      problems.push({ key: spec.key, problem: 'required' });
      continue;
    }
    if (missing) continue;

    if (spec.dataType === 'number' && !Number.isFinite(Number(value))) {
      problems.push({ key: spec.key, problem: 'notANumber' });
    }
    if (
      spec.dataType === 'select' &&
      (spec.options ?? []).length &&
      !(spec.options ?? []).includes(String(value))
    ) {
      problems.push({ key: spec.key, problem: 'notAnOption' });
    }
  }

  return problems;
}

/** A run that records nothing moves nothing — refused at post, not at save. */
export function runRecordsSomething(
  run: Pick<ProductionRunRow, 'inputs' | 'outputs' | 'wastes'>,
): boolean {
  return (
    (run.inputs?.length ?? 0) +
      (run.outputs?.length ?? 0) +
      (run.wastes?.length ?? 0) >
    0
  );
}

/** The empty value a fresh reading of each type starts at. */
export function blankMeasurement(type: MeasurementType): unknown {
  return type === 'boolean' ? false : '';
}
