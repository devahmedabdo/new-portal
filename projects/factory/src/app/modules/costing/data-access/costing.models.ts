import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Costing — what a batch actually cost, against what it was supposed to.
 *
 * ## Three figures the screen must never add together
 *
 * `wasteCost` is NOT part of `actualTotal`: the material is already in the total,
 * having been issued, and this is the same money looked at as a loss rather than
 * as an input. `recoverableQuantity` is not part of the loss — re-pulped broke
 * went round twice. And `costPerUnit` is over the GOOD output, never the plan.
 *
 * ## The rate on a line is a SNAPSHOT
 *
 * Render the line's own rate, never one freshly fetched from the component
 * catalogue: raising a tariff does not re-price a processed sheet, so the two
 * legitimately differ and a screen that re-fetched would contradict the document
 * it is rendering.
 */

export type CostSheetStatus = 'draft' | 'approved';

/** Where an actual figure came from. Printed beside every line. */
export type CostSource = 'ledger' | 'computed' | 'keyed';

export type CostComponentType =
  | 'material'
  | 'chemical'
  | 'energy'
  | 'labour'
  | 'machine'
  | 'overhead';

export type CostBasis =
  | 'per_output_unit'
  | 'per_input_unit'
  | 'per_machine_hour'
  | 'per_labour_hour'
  | 'per_order'
  | 'actual';

export interface CostSheetLine {
  costComponentId?: ObjectId | null;
  /** Snapshotted, so the sheet reads without a join and survives a rename. */
  code?: string;
  name?: LocalizedText;
  componentType: CostComponentType;
  basis: CostBasis;
  /** The PLANNED rate as it stood when the sheet was processed. A snapshot. */
  rate?: number | null;
  rateUnit?: string | null;
  /** What the rate was multiplied by — measured, not planned. */
  driverQuantity: number;
  /** What the plan assumed. The other half of a variance. */
  plannedDriverQuantity: number;
  plannedAmount: number;
  actualAmount: number;
  /** `actual − planned`. Positive is an overrun. */
  variance: number;
  source: CostSource;
  notes?: string | null;
}

export interface CostSheetRow extends SoftDeletable {
  code: string;
  productionOrderId: ObjectId;
  productionOrder?: {
    _id: ObjectId;
    code: string;
    orderStatus: string;
    targetQuantity: number;
    producedQuantity: number;
    orderDate: string;
  } | null;
  productId?: ObjectId | null;
  product?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  productionLineId?: ObjectId | null;
  productionLine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  costDate: string;
  sheetStatus: CostSheetStatus;

  // ---- the drivers, measured from the posted runs ----
  producedQuantity: number;
  wasteQuantity: number;
  recoverableQuantity: number;
  /** `waste − recoverable`. What was actually lost. */
  netWasteQuantity: number;
  plannedQuantity: number;
  consumedQuantity: number;
  machineHours: number;
  labourHours: number;

  // ---- the money ----
  /** From the LEDGER, never keyed. */
  materialCost: number;
  lines: CostSheetLine[];
  plannedTotal: number;
  actualTotal: number;
  variance: number;
  /** `actualTotal ÷ producedQuantity`. Over the GOOD output. */
  costPerUnit: number;
  /** NOT part of `actualTotal` — the same money seen as a loss. */
  wasteCost: number;

  processedAt?: string | null;
  approvedAt?: string | null;
  approvedBy?: ObjectId | null;
  notes?: string | null;
}

export interface CostSheetPayload {
  code?: string;
  productionOrderId: ObjectId;
  costDate?: string;
  notes?: string;
}

/**
 * The figures nothing in the system can derive.
 *
 * Omitting one does NOT clear it — a previously keyed figure survives a re-run,
 * because losing somebody's energy bill on every press would make the button
 * unusable. Send `amount: 0` to clear.
 */
export interface ProcessPayload {
  actuals?: { costComponentId: ObjectId; amount: number }[];
}

export interface CostSheetEnums {
  statuses: CostSheetStatus[];
  sources: CostSource[];
  componentTypes: CostComponentType[];
  bases: CostBasis[];
}

/** `GET /cost-sheets/reports/cost-per-unit` — weighted by output. */
export interface CostPerUnitRow {
  productId: ObjectId;
  sheets: number;
  produced: number;
  netWaste: number;
  material: number;
  planned: number;
  actual: number;
  wasteCost: number;
  variance: number;
  costPerUnit: number;
}

/** `GET /cost-sheets/reports/variance` — the buckets are the vocabulary. */
export interface VarianceRow {
  componentType: CostComponentType;
  planned: number;
  actual: number;
  variance: number;
}

// ─────────────────────────── the arithmetic the screens mirror ───────────────

/** Drafts only — an approved sheet is a figure somebody quoted from. */
export function sheetIsEditable(row: Pick<CostSheetRow, 'sheetStatus'>): boolean {
  return row.sheetStatus === 'draft';
}

export function canProcess(row: Pick<CostSheetRow, 'sheetStatus'>): boolean {
  return row.sheetStatus === 'draft';
}

/** Approving before processing is refused — it would report a cost of nothing. */
export function canApprove(
  row: Pick<CostSheetRow, 'sheetStatus' | 'processedAt'>,
): boolean {
  return row.sheetStatus === 'draft' && Boolean(row.processedAt);
}

export function sheetTone(
  status: CostSheetStatus,
): 'neutral' | 'success' {
  return status === 'approved' ? 'success' : 'neutral';
}

/**
 * How a variance reads.
 *
 * By DIRECTION, not by size — and an underrun is deliberately **not** coloured
 * as good news: it usually means the batch made less than planned at the same
 * rate, which is the opposite of a saving. Warning either way, success never.
 */
export function varianceTone(
  variance: number | null | undefined,
): 'neutral' | 'warning' | 'error' {
  const value = Number(variance) || 0;
  if (Math.abs(value) < 0.005) return 'neutral';
  return value > 0 ? 'error' : 'warning';
}

/** Where a figure came from, as a colour. `keyed` is the one worth noticing. */
export function sourceTone(
  source: CostSource,
): 'neutral' | 'primary' | 'warning' {
  if (source === 'ledger') return 'primary';
  if (source === 'keyed') return 'warning';
  return 'neutral';
}

/** The lines of one component type, in the order the sheet lists them. */
export function linesOfType(
  row: Pick<CostSheetRow, 'lines'> | null | undefined,
  type: CostComponentType,
): CostSheetLine[] {
  return (row?.lines ?? []).filter((line) => line.componentType === type);
}

/** Which component types this sheet actually has lines for. */
export function typesPresent(
  row: Pick<CostSheetRow, 'lines'> | null | undefined,
): CostComponentType[] {
  const seen: CostComponentType[] = [];
  for (const line of row?.lines ?? []) {
    if (!seen.includes(line.componentType)) seen.push(line.componentType);
  }
  return seen;
}

/** What one component type cost in total. */
export function actualOfType(
  row: Pick<CostSheetRow, 'lines'> | null | undefined,
  type: CostComponentType,
): number {
  return round2(
    linesOfType(row, type).reduce(
      (sum, line) => sum + (Number(line.actualAmount) || 0),
      0,
    ),
  );
}

export function varianceOfType(
  row: Pick<CostSheetRow, 'lines'> | null | undefined,
  type: CostComponentType,
): number {
  return round2(
    linesOfType(row, type).reduce(
      (sum, line) => sum + (Number(line.variance) || 0),
      0,
    ),
  );
}

/**
 * The lines a human has to fill in.
 *
 * An `actual`-basis component carries no rate and nothing can derive its
 * figure, so the form collects it. A sheet with one still at zero is a sheet
 * whose cost per ton is understated, which is worth saying out loud.
 */
export function keyedLines(
  row: Pick<CostSheetRow, 'lines'> | null | undefined,
): CostSheetLine[] {
  return (row?.lines ?? []).filter((line) => line.source === 'keyed');
}

export function unfilledKeyedLines(
  row: Pick<CostSheetRow, 'lines'> | null | undefined,
): CostSheetLine[] {
  return keyedLines(row).filter((line) => !(Number(line.actualAmount) > 0));
}

/**
 * The share of the total one component type carries.
 *
 * Read as a percentage of the actual, which is what a cost breakdown is for.
 * Zero rather than a division by nothing on an unprocessed sheet.
 */
export function shareOfTotal(
  row: Pick<CostSheetRow, 'lines' | 'actualTotal'> | null | undefined,
  type: CostComponentType,
): number {
  const total = Number(row?.actualTotal) || 0;
  if (!total) return 0;
  return Math.round((actualOfType(row, type) * 100 * 10) / total) / 10;
}

/**
 * The yield: good output over what was consumed.
 *
 * `null` where nothing was consumed, rather than a confident zero — an
 * unprocessed sheet has no yield, and printing 0% would read as a total loss.
 */
export function yieldPercentOf(
  row: Pick<CostSheetRow, 'producedQuantity' | 'consumedQuantity'> | null | undefined,
): number | null {
  const consumed = Number(row?.consumedQuantity) || 0;
  if (!consumed) return null;
  return (
    Math.round(((Number(row?.producedQuantity) || 0) * 100 * 10) / consumed) / 10
  );
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
