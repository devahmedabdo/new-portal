import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Manufacturing setup — how the factory is configured to make things.
 *
 * ## The idea the whole area rests on
 *
 * **The process is data.** A stage is a row that DECLARES what it measures, and
 * phase 4's production run stores a keyed map of values against that
 * declaration. Adding a stage, or a reading to one, is a row — not a screen and
 * not a deployment. That is requirement 30, and it is why `StageMeasurement`
 * looks like a form-field definition: it is one.
 *
 * ## Three naming traps, all the same trap
 *
 * `recipeStatus`, never `status` — that is soft-delete. And two more pairs that
 * are easy to conflate:
 *
 * - **`StageMeasurement.min`/`max` WARN. `QualityParameter` bounds REJECT.** A
 *   drying temperature outside its band is a real reading of a machine
 *   misbehaving, and refusing to record it loses the diagnosis. A quality bound
 *   is a judgement about the product, and phase 5 fails a reel on it.
 * - **`isActive` retires; `status` deletes.** As everywhere else here.
 */

// ----- production lines -------------------------------------------------------

export interface ProductionLineRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  outputWarehouseId?: ObjectId | null;
  outputWarehouse?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  departmentId?: ObjectId | null;
  department?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  /**
   * Nameplate figures, and **planning figures only** — nothing refuses an order
   * that exceeds them, because a mill routinely runs over its plate for a shift.
   */
  capacityPerHour?: number | null;
  maxWidth?: number | null;
  minGsm?: number | null;
  maxGsm?: number | null;
  description?: string | null;
  isActive: boolean;
}

export interface ProductionLinePayload {
  code?: string;
  name: LocalizedText;
  outputWarehouseId?: ObjectId;
  departmentId?: ObjectId;
  capacityPerHour?: number | null;
  maxWidth?: number | null;
  minGsm?: number | null;
  maxGsm?: number | null;
  description?: string;
  isActive?: boolean;
}

// ----- machines ---------------------------------------------------------------

export type MachineType =
  | 'pulper'
  | 'screen'
  | 'cleaner'
  | 'refiner'
  | 'former'
  | 'press'
  | 'dryer'
  | 'reel'
  | 'slitter'
  | 'boiler'
  | 'other';

export interface MachineRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  /** Required: a machine with no line cannot be scheduled and appears nowhere. */
  productionLineId: ObjectId;
  productionLine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  machineType: MachineType;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  commissionedAt?: string | null;
  capacityPerHour?: number | null;
  /** What an hour costs. Phase 8 multiplies it; nothing uses it yet. */
  hourlyRate?: number | null;
  notes?: string | null;
  /**
   * Retirement, **not** operating state.
   *
   * There is deliberately no running/stopped field: whether a machine is running
   * is a reading of the downtime records and the stage runs, and a stored flag is
   * wrong the first morning somebody forgets to clear it. Do not build a
   * start/stop toggle on this.
   */
  isActive: boolean;
}

export interface MachinePayload {
  code?: string;
  name: LocalizedText;
  productionLineId: ObjectId;
  machineType?: MachineType;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  commissionedAt?: string;
  capacityPerHour?: number | null;
  hourlyRate?: number | null;
  notes?: string;
  isActive?: boolean;
}

export interface MachineEnums {
  types: MachineType[];
}

// ----- production stages — the configurable process --------------------------

export type MeasurementType = 'number' | 'text' | 'boolean' | 'select';

/**
 * One reading a stage records — the thing that makes the process configurable.
 *
 * `key` is the map key on a production run, so it is a camelCase identifier and
 * **immutable once the stage has any**: renaming or removing one orphans every
 * value stored under it, silently, because a missing map key reads as "not
 * measured" rather than as an error. The server refuses it; the UI must not
 * offer it.
 */
export interface StageMeasurement {
  key: string;
  name: LocalizedText;
  /** A gauge label — `°C`, `min`, `%`. Not an `ErpUnit`; nothing is stocked in it. */
  unit?: string | null;
  dataType: MeasurementType;
  required: boolean;
  /** A plausibility band that WARNS. Quality bounds that reject are their own table. */
  min?: number | null;
  max?: number | null;
  /** The choices, for a `select`. Ignored for every other type. */
  options: string[];
  hint?: string | null;
}

export interface StageMeasurementPayload {
  key: string;
  name: LocalizedText;
  unit?: string;
  dataType?: MeasurementType;
  required?: boolean;
  min?: number | null;
  max?: number | null;
  options?: string[];
  hint?: string;
}

export interface ProductionStageRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  /**
   * Ascending, with gaps of ten so an insert costs no renumbering.
   *
   * It does NOT enforce order — a mill re-pulps broke and re-screens a bad batch,
   * and software that refused would describe a factory that does not exist.
   */
  sequence: number;
  /** What the stage DOES. The run screen reads these, not the stage's name. */
  consumesInput: boolean;
  producesOutput: boolean;
  producesWaste: boolean;
  isQualityCheckpoint: boolean;
  measurements: StageMeasurement[];
  productionLineId?: ObjectId | null;
  productionLine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  defaultWarehouseId?: ObjectId | null;
  description?: string | null;
  isActive: boolean;
  /** Seeded rows the framework protects from deletion. */
  isSystem?: boolean;
}

export interface ProductionStagePayload {
  code?: string;
  name: LocalizedText;
  /** Omitted, the server puts it ten past the last. */
  sequence?: number | null;
  consumesInput?: boolean;
  producesOutput?: boolean;
  producesWaste?: boolean;
  isQualityCheckpoint?: boolean;
  measurements?: StageMeasurementPayload[];
  productionLineId?: ObjectId;
  defaultWarehouseId?: ObjectId;
  description?: string;
  isActive?: boolean;
}

export interface StageEnums {
  measurementTypes: MeasurementType[];
}

/** A stage that neither consumes, produces nor wastes is refused by the server. */
export function stageDoesSomething(
  stage: Pick<ProductionStageRow, 'consumesInput' | 'producesOutput' | 'producesWaste'>,
): boolean {
  return Boolean(
    stage.consumesInput || stage.producesOutput || stage.producesWaste,
  );
}

/**
 * A measurement key must be a plain camelCase identifier.
 *
 * Mirrored from the server: it becomes a Mongo map key, so a dot would nest and
 * a `$` would be an operator. Validating in the form turns a 422 into an input
 * that cannot be made.
 */
export const MEASUREMENT_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9]*$/;

export function isValidMeasurementKey(key: string): boolean {
  return MEASUREMENT_KEY_PATTERN.test(String(key ?? '').trim());
}

// ----- waste types ------------------------------------------------------------

export type WasteCategory =
  | 'broke'
  | 'metal'
  | 'plastic'
  | 'dirt'
  | 'rejects'
  | 'trim'
  | 'other';

export interface WasteTypeRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  category: WasteCategory;
  /**
   * It goes back into the process.
   *
   * The flag phase 8's yield arithmetic turns on — re-pulped broke is not lost
   * material, it is material that went round twice. Counting it as waste
   * understates yield and overstates cost.
   */
  isRecoverable: boolean;
  /** Required whenever recoverable, or the material leaves the ledger. */
  itemId?: ObjectId | null;
  item?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  disposalCostPerUnit?: number | null;
  description?: string | null;
  isActive: boolean;
}

export interface WasteTypePayload {
  code?: string;
  name: LocalizedText;
  category?: WasteCategory;
  isRecoverable?: boolean;
  itemId?: ObjectId;
  disposalCostPerUnit?: number | null;
  description?: string;
  isActive?: boolean;
}

export interface WasteTypeEnums {
  categories: WasteCategory[];
}

// ----- quality parameters -----------------------------------------------------

export type ToleranceMode = 'range' | 'symmetric' | 'minimum' | 'maximum';

export interface QualityParameterRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  unit?: string | null;
  toleranceMode: ToleranceMode;
  /** For `symmetric` — `500 ± 10` is target 500, tolerance 10. */
  target?: number | null;
  tolerance?: number | null;
  /** For `range` and `minimum`. */
  minValue?: number | null;
  /** For `range` and `maximum`. */
  maxValue?: number | null;
  precision: number;
  /** Phase 5 refuses to approve a lot with a required parameter unmeasured. */
  isRequired: boolean;
  sequence: number;
  description?: string | null;
  isActive: boolean;
}

export interface QualityParameterPayload {
  code?: string;
  name: LocalizedText;
  unit?: string;
  toleranceMode?: ToleranceMode;
  target?: number | null;
  tolerance?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  precision?: number | null;
  isRequired?: boolean;
  sequence?: number | null;
  description?: string;
  isActive?: boolean;
}

export interface QualityParameterEnums {
  toleranceModes: ToleranceMode[];
}

/**
 * Which bounds a mode needs — mirrored from the server.
 *
 * A parameter with a mode and no bounds is a test that **can never fail**, and
 * phase 5 would pass every reading against it. A quality check that always
 * passes is worse than no check, because somebody relies on it. So the form
 * shows exactly the fields the mode uses and requires them.
 */
export const TOLERANCE_FIELDS: Record<ToleranceMode, readonly string[]> = {
  symmetric: ['target', 'tolerance'],
  range: ['minValue', 'maxValue'],
  minimum: ['minValue'],
  maximum: ['maxValue'],
};

export function toleranceIsComplete(
  input: Pick<
    QualityParameterRow,
    'toleranceMode' | 'target' | 'tolerance' | 'minValue' | 'maxValue'
  >,
): boolean {
  const needed = TOLERANCE_FIELDS[input.toleranceMode] ?? [];
  return needed.every((field) => (input as any)[field] != null);
}

/** How the bounds read on a screen — `500 ± 10`, `6–9 %`, `≥ 22`. */
export function toleranceLabel(
  row: Pick<
    QualityParameterRow,
    'toleranceMode' | 'target' | 'tolerance' | 'minValue' | 'maxValue' | 'unit'
  >,
): string {
  const unit = row.unit ? ` ${row.unit}` : '';
  switch (row.toleranceMode) {
    case 'symmetric':
      return row.target == null ? '—' : `${row.target} ± ${row.tolerance ?? 0}${unit}`;
    case 'range':
      return row.minValue == null || row.maxValue == null
        ? '—'
        : `${row.minValue} – ${row.maxValue}${unit}`;
    case 'minimum':
      return row.minValue == null ? '—' : `≥ ${row.minValue}${unit}`;
    case 'maximum':
      return row.maxValue == null ? '—' : `≤ ${row.maxValue}${unit}`;
    default:
      return '—';
  }
}

// ----- cost components -------------------------------------------------------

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

export interface CostComponentRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  componentType: CostComponentType;
  basis: CostBasis;
  /** Absent for an `actual` component, whose figure comes from the ledger. */
  rate?: number | null;
  rateUnit?: string | null;
  productionLineId?: ObjectId | null;
  productionLine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  description?: string | null;
  isActive: boolean;
}

export interface CostComponentPayload {
  code?: string;
  name: LocalizedText;
  componentType?: CostComponentType;
  basis?: CostBasis;
  rate?: number | null;
  rateUnit?: string;
  productionLineId?: ObjectId;
  description?: string;
  isActive?: boolean;
}

export interface CostComponentEnums {
  types: CostComponentType[];
  bases: CostBasis[];
}

/**
 * An `actual` component takes no rate; every other basis requires one.
 *
 * A basis with no rate makes the planned cost quietly incomplete — the variance
 * gets blamed on whatever component DID have one. A rate on an `actual`
 * component is a second answer to a question the ledger already answers.
 */
export function rateIsRequired(basis: CostBasis | null | undefined): boolean {
  return Boolean(basis) && basis !== 'actual';
}

// ----- recipes ---------------------------------------------------------------

export type RecipeStatus = 'draft' | 'active' | 'archived';

export type RecipeLineType = 'material' | 'chemical' | 'additive' | 'water';

export interface RecipeLine {
  /** Required for everything but `water`, which many mills do not stock. */
  itemId?: ObjectId | null;
  label?: string | null;
  lineType: RecipeLineType;
  /** Per ONE unit of `outputQuantity`, in the input item's base unit. */
  quantity: number;
  /** What the operator sets on the pump. Real, and not derivable from quantity. */
  dosage?: number | null;
  dosageUnit?: string | null;
  expectedLossPercent?: number | null;
  notes?: string | null;
  /**
   * The share of the FURNISH — **derived server-side, over material lines only**.
   *
   * `null` on a chemical or water line, and that is the point: 35 kg of starch
   * per tonne must not dilute "70% old corrugated". Never send it, never compute
   * it client-side over all the lines.
   */
  sharePercent?: number | null;
}

export interface RecipeLinePayload {
  itemId?: ObjectId;
  label?: string;
  lineType?: RecipeLineType;
  quantity: number;
  dosage?: number | null;
  dosageUnit?: string;
  expectedLossPercent?: number | null;
  notes?: string;
}

export interface RecipeRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  productId: ObjectId;
  product?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    baseUomId?: ObjectId;
  } | null;
  /** Usually 1000 — one tonne in kilogrammes. The quantities are stated per this. */
  outputQuantity: number;
  productionLineId?: ObjectId | null;
  productionLine?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  version: number;
  recipeStatus: RecipeStatus;
  effectiveFrom?: string | null;
  /** Empty means still current. */
  effectiveTo?: string | null;
  lines: RecipeLine[];
  /** The factory's own figure. The expected WASTE is its complement. */
  expectedYieldPercent?: number | null;
  grade?: string | null;
  targetGsm?: number | null;
  targetWidth?: number | null;
  waterPerUnit?: number | null;
  notes?: string | null;
  approvedAt?: string | null;
  approvedBy?: ObjectId | null;

  // ---- attached on read, computed server-side -----------------------------
  /** Sum of every line. */
  totalInput?: number;
  /** Sum of the MATERIAL lines — the denominator of every share. */
  furnishInput?: number;
  /** `100 − expectedYieldPercent`. Never a stored column. */
  expectedWastePercent?: number | null;
}

export interface RecipePayload {
  code?: string;
  name: LocalizedText;
  productId: ObjectId;
  outputQuantity?: number | null;
  productionLineId?: ObjectId;
  lines: RecipeLinePayload[];
  expectedYieldPercent?: number | null;
  grade?: string;
  targetGsm?: number | null;
  targetWidth?: number | null;
  waterPerUnit?: number | null;
  notes?: string;
}

/**
 * Activation.
 *
 * Omit `effectiveTo` for a **succession** — it takes over and closes the running
 * recipe the day before. Send one for an **insertion**, and an overlap is
 * REFUSED rather than resolved: auto-closing there would truncate a period
 * somebody deliberately bounded.
 */
export interface ActivateRecipePayload {
  effectiveFrom?: string;
  effectiveTo?: string;
}

export interface RecipeEnums {
  statuses: RecipeStatus[];
  lineTypes: RecipeLineType[];
}

/** A recipe scaled to a target output — what a production order plans with. */
export interface RecipePlan {
  recipeId: ObjectId;
  code: string;
  version: number;
  targetQuantity: number;
  factor: number;
  lines: (RecipeLine & { plannedQuantity: number })[];
  expectedYieldPercent: number | null;
  expectedWastePercent: number | null;
  plannedWater: number | null;
}

/** Drafts only — an active recipe is what past orders were placed against. */
export function recipeIsEditable(row: Pick<RecipeRow, 'recipeStatus'>): boolean {
  return row.recipeStatus === 'draft';
}

export function canActivateRecipe(row: Pick<RecipeRow, 'recipeStatus'>): boolean {
  return row.recipeStatus === 'draft';
}

export function canArchiveRecipe(row: Pick<RecipeRow, 'recipeStatus'>): boolean {
  return row.recipeStatus === 'active';
}

/** A new version is the supported way to change an active or archived formula. */
export function canVersionRecipe(row: Pick<RecipeRow, 'recipeStatus'>): boolean {
  return row.recipeStatus !== 'draft';
}

/**
 * Is the recipe in force on a date?
 *
 * Mirrors the server's window logic, including the part that is easy to get
 * wrong: a missing `effectiveTo` means **still current**, so it must be treated
 * as open rather than as "ends at epoch".
 */
export function isInForce(
  row: Pick<RecipeRow, 'recipeStatus' | 'effectiveFrom' | 'effectiveTo'>,
  on: Date = new Date(),
): boolean {
  if (row.recipeStatus === 'draft') return false;
  if (!row.effectiveFrom) return false;
  if (new Date(row.effectiveFrom) > on) return false;
  if (!row.effectiveTo) return true;
  return new Date(row.effectiveTo) >= on;
}

// ----- shared display helpers ------------------------------------------------

export function recipeTone(
  status: RecipeStatus,
): 'neutral' | 'success' | 'warning' {
  if (status === 'active') return 'success';
  if (status === 'archived') return 'warning';
  return 'neutral';
}

/** Recoverable waste reads as a recovery, not a loss. */
export function wasteTone(
  row: Pick<WasteTypeRow, 'isRecoverable'>,
): 'success' | 'error' {
  return row.isRecoverable ? 'success' : 'error';
}

/**
 * `isActive` as the string `StatusBadge` expects.
 *
 * Not `[value]="row.isActive"`: the badge renders `@if (value(); as status)`, so a
 * raw `false` is falsy and draws a dash where "retired" belongs — a retired row
 * reading as "no data". Each module declares its own copy; see `inventory.models`.
 */
export function usableValue(row: { isActive?: boolean } | null | undefined): string {
  return row?.isActive ? 'true' : 'false';
}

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

export function formatPercent(value: number | null | undefined): string {
  if (value == null) return '—';
  return `${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}%`;
}

/** A row labelled for the shared deleted-records screen. */
export type Labelled<T> = T & { name: string | LocalizedText };
