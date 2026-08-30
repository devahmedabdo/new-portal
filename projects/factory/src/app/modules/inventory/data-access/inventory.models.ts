import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Inventory: units of measure, item categories, items and warehouses.
 *
 * This is the foundation the rest of the ERP books against — purchasing,
 * production and sales all point at an item and a warehouse — which is why it
 * is built first.
 *
 * Two fields appear on every record here and are NOT the same thing:
 *
 *  - `status` is the soft-delete lifecycle (`active` / `inactive` / `deleted`).
 *  - `isActive` retires a record from pickers while its history stays readable.
 *
 * A retired unit still explains what an old quantity meant; a deleted one is
 * hidden entirely. The UI shows them as two separate badges on purpose.
 */

// ----- units of measure -------------------------------------------------------

/**
 * What a unit measures. Conversion only ever happens WITHIN a dimension: two
 * units are convertible when they share one, which is why an item's purchase
 * and sales units must sit in the same dimension as its base.
 */
export type UomDimension = 'weight' | 'length' | 'area' | 'volume' | 'count';

export interface UnitRow extends SoftDeletable {
  /** Stored uppercase. Send `ton`, get `TON`. Generated as `UOM-00001` if omitted. */
  code: string;
  name: LocalizedText;
  symbol?: string | null;
  dimension: UomDimension;
  /** Exactly one unit per dimension is the base, and it is worth 1 of itself. */
  isBase: boolean;
  /** How many base units this one is worth. Forced to 1 when `isBase`. */
  factorToBase: number;
  /** Decimals to round a converted quantity to (0-6). Formats inputs. */
  precision: number;
  isActive: boolean;
}

export interface UnitPayload {
  code?: string;
  name: LocalizedText;
  symbol?: string;
  dimension: UomDimension;
  isBase?: boolean;
  /** Must be greater than 0. Ignored (forced to 1) when `isBase` is true. */
  factorToBase?: number;
  precision?: number;
  isActive?: boolean;
}

/**
 * A `/units/lookup` row. `dimension` and `precision` ride along deliberately:
 * the item form needs them to filter the purchase/sales pickers and to format
 * quantities without a second request.
 */
export interface UnitLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: LocalizedText;
  symbol?: string | null;
  dimension: UomDimension;
  precision: number;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

// ----- item categories --------------------------------------------------------

/**
 * Flat by design — no `parentId`, no tree endpoint. Nesting is a likely later
 * addition, so nothing here assumes a category cannot gain a parent.
 */
export interface ItemCategoryRow extends SoftDeletable {
  /** Stored uppercase. Generated as `IC-00001` if omitted. */
  code: string;
  name: LocalizedText;
  description?: string | null;
  isActive: boolean;
}

export interface ItemCategoryPayload {
  code?: string;
  name: LocalizedText;
  description?: string;
  isActive?: boolean;
}

// ----- items ------------------------------------------------------------------

export type ItemType =
  | 'raw_material'
  | 'semi_finished'
  | 'finished_good'
  | 'chemical'
  | 'spare_part'
  | 'packaging'
  | 'consumable';

/**
 * How stock of this item is identified once movements exist.
 *
 * Nothing reads it yet — the stock-movement module does not exist — but it is
 * captured now so the data is already right when it lands.
 */
export type ItemTracking = 'none' | 'batch' | 'reel';

/** `GET /items/enums` — build both selects from this, never from a literal. */
export interface ItemEnums {
  types: ItemType[];
  tracking: ItemTracking[];
}

/**
 * Paper properties. Every field is optional, and the block as a whole is
 * optional: these are meaningless on a bearing or a drum of starch.
 *
 * `grade` is free text on purpose — every mill names its grades differently.
 */
export interface PaperSpec {
  grade?: string | null;
  /** Basis weight in g/m2 — the number a mill identifies a product by. */
  gsm?: number | null;
  /** Reel width, mm. */
  width?: number | null;
  reelDiameter?: number | null;
  /** Typically 76 or 152, mm. */
  coreDiameter?: number | null;
  /** Bursting factor. */
  bf?: number | null;
  /** Concora medium test, for fluting. */
  cmt?: number | null;
  /** Percent, 0-100. */
  moisture?: number | null;
  /** ISO brightness, percent 0-100. */
  brightness?: number | null;
}

/** Populated reference the list and detail both carry, so a table needs no lookups. */
export interface ItemCategoryRef {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
}

export interface ItemUnitRef {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  symbol?: string | null;
}

export interface ItemRow extends SoftDeletable {
  /** Stored uppercase. Generated as `ITM-00001` if omitted. */
  code: string;
  name: LocalizedText;
  categoryId: ObjectId;
  /** Populated on list AND detail. */
  category?: ItemCategoryRef | null;
  type: ItemType;
  /** What every stored quantity of this item means. The anchor for the rest. */
  baseUomId: ObjectId;
  /** Populated on list AND detail. */
  baseUom?: ItemUnitRef | null;
  /** Raw ids — resolve from `/units/lookup` to display them. */
  purchaseUomId?: ObjectId | null;
  salesUomId?: ObjectId | null;
  tracking: ItemTracking;
  paperSpec?: PaperSpec | null;
  /** All in base units. */
  reorderLevel?: number | null;
  minStock?: number | null;
  maxStock?: number | null;
  /** Per base unit. */
  standardCost?: number | null;
  barcode?: string | null;
  notes?: string | null;
  isActive: boolean;
}

export interface ItemPayload {
  code?: string;
  name: LocalizedText;
  /** Required, and the category must be ACTIVE. */
  categoryId: ObjectId;
  type: ItemType;
  /** Required, and the unit must be ACTIVE. */
  baseUomId: ObjectId;
  /** Optional, but must share the base unit dimension. */
  purchaseUomId?: ObjectId | null;
  salesUomId?: ObjectId | null;
  tracking?: ItemTracking;
  paperSpec?: PaperSpec | null;
  reorderLevel?: number | null;
  minStock?: number | null;
  maxStock?: number | null;
  standardCost?: number | null;
  barcode?: string;
  notes?: string;
  isActive?: boolean;
}

// ----- warehouses -------------------------------------------------------------

export type WarehouseType =
  | 'raw_material'
  | 'finished_goods'
  | 'spare_parts'
  | 'production_floor'
  | 'quarantine'
  | 'general';

/**
 * Where stock is held. A warehouse is a storage location, NOT a branch: it
 * never restricts who may see a record, since the ERP has no branch scoping at
 * all. It only says where quantity sits.
 */
export interface WarehouseRow extends SoftDeletable {
  /** Stored uppercase. Generated as `WH-00001` if omitted. */
  code: string;
  name: LocalizedText;
  type: WarehouseType;
  address?: string | null;
  phone?: string | null;
  /** Informational only — it grants that user no permissions here. */
  managerId?: ObjectId | null;
  /** At most one warehouse holds this; the server demotes the previous one. */
  isDefault: boolean;
  /**
   * Whether an issue may take this warehouse below zero. Nothing enforces it
   * yet — the stock-movement module that reads it does not exist.
   */
  allowNegativeStock: boolean;
  isActive: boolean;
}

export interface WarehousePayload {
  code?: string;
  name: LocalizedText;
  type?: WarehouseType;
  address?: string;
  phone?: string;
  managerId?: ObjectId | null;
  isDefault?: boolean;
  allowNegativeStock?: boolean;
  isActive?: boolean;
}

/** The `isActive` flag, as the value the shared status badge renders. */
export function usableValue(row: { isActive?: boolean } | null | undefined): string {
  return row?.isActive ? 'true' : 'false';
}
