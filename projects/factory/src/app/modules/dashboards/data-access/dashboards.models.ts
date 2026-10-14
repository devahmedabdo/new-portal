import { LocalizedText, ObjectId } from '../../../core/models/erp.models';

/** The window every dashboard takes. Both ends are required by the server. */
export interface DashboardWindow {
  from: string;
  to: string;
  productionLineId?: ObjectId;
  productId?: ObjectId;
  partnerId?: ObjectId;
}

// ── production ──────────────────────────────────────────────────────────────

export interface ProductionTotals {
  produced: number;
  wasteQuantity: number;
  /** Broke that went back into the pulper. **Not a loss.** */
  recoverableQuantity: number;
  /** What was actually lost — the figure a yield conversation needs. */
  netWasteQuantity: number;
  consumed: number;
  machineHours: number;
  runs: number;
  /**
   * Good output over good output plus **net** waste, 0–1.
   *
   * Not over produced + all waste: recoverable broke is already inside
   * `consumed`, having gone round twice. Computing it the other way understates
   * a mill by exactly the broke it recovers — penalising the ones that recycle
   * best. **Never re-derive this client-side from `wasteQuantity`.**
   */
  yieldPercent: number | null;
  /** Output per hour actually run. Null when every run is still open. */
  ratePerHour: number | null;
}

export interface ProductionLineRow extends ProductionTotals {
  /** `'unassigned'` when the run's order names no line. */
  productionLineId: ObjectId | 'unassigned';
}

export interface ProductionProductRow {
  productId: ObjectId;
  produced: number;
}

export interface ProductionDashboard {
  from: string;
  to: string;
  totals: ProductionTotals;
  byLine: ProductionLineRow[];
  byProduct: ProductionProductRow[];
}

// ── waste ───────────────────────────────────────────────────────────────────

export interface WasteTypeRow {
  wasteTypeId: ObjectId;
  code: string;
  name: LocalizedText | null;
  category: string;
  /** Flagged, never filtered out — it is not a loss, but it is still waste. */
  isRecoverable: boolean;
  quantity: number;
  /** Zero on a recoverable type: it was never hauled away. */
  disposalCost: number;
  events: number;
  /** Share of ALL waste, recoverable included. The rows sum to 1. */
  share: number;
}

export interface WasteStageRow {
  productionStageId: ObjectId | '—';
  quantity: number;
}

export interface WasteDashboard {
  from: string;
  to: string;
  totals: {
    wasteQuantity: number;
    recoverableQuantity: number;
    netWasteQuantity: number;
    disposalCost: number;
  };
  byType: WasteTypeRow[];
  byStage: WasteStageRow[];
}

// ── customer profitability ──────────────────────────────────────────────────

export interface CustomerProfitRow {
  partnerId: ObjectId;
  code: string;
  name: string;
  /** Posted sales invoices in the window. */
  revenue: number;
  /**
   * What the LEDGER valued the despatched goods at.
   *
   * Never the delivery note's `totalAmount`, which is a selling price. The two
   * figures are sourced independently, which is the only way the margin means
   * anything.
   */
  cost: number;
  margin: number;
  /** Null when there was no revenue — see `unbilledDeliveries`. */
  marginPercent: number | null;
  invoices: number;
  deliveries: number;
  /**
   * Despatches in this window that no posted invoice names.
   *
   * The size of the timing gap, made visible as data. A large number means the
   * margin is understated because the invoice has not been raised yet — which
   * is the difference between "this customer is unprofitable" and "we have not
   * billed them".
   */
  unbilledDeliveries: number;
}

export interface ProfitabilityDashboard {
  from: string;
  to: string;
  rows: CustomerProfitRow[];
  totals: {
    revenue: number;
    cost: number;
    margin: number;
    unbilledDeliveries: number;
  };
}

// ── formatting, mirrored from the maintenance dashboards ────────────────────

/** A 0–1 ratio as a percentage, or a dash when it is null. */
export function formatRatio(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${Math.round(Number(value) * 1000) / 10}%`;
}

/**
 * The tone for a yield figure.
 *
 * A paper mill running below 90% is losing real money; below 80% something is
 * wrong. Null reads neutral — no output is neither good nor bad.
 */
export function yieldTone(
  value: number | null | undefined,
): 'success' | 'warning' | 'error' | 'neutral' {
  if (value === null || value === undefined) return 'neutral';
  if (value >= 0.9) return 'success';
  if (value >= 0.8) return 'warning';
  return 'error';
}

/**
 * The tone for a margin.
 *
 * A negative margin is red — but a **null** one is neutral, not red: it means
 * there was no revenue to divide by, which on this screen almost always means
 * an unbilled despatch rather than a loss.
 */
export function marginTone(
  row: Pick<CustomerProfitRow, 'marginPercent' | 'unbilledDeliveries'>,
): 'success' | 'warning' | 'error' | 'neutral' {
  if (row.marginPercent === null) return 'neutral';
  if (row.marginPercent < 0) return 'error';
  if (row.marginPercent < 0.1) return 'warning';
  return 'success';
}

/**
 * One figure on the landing page.
 *
 * `value: null` with `permitted: false` means **you may not see this** — it is
 * NOT zero. The distinction is the whole reason the shape is an object rather
 * than a number: a confident `0` for a figure the reader is not entitled to
 * reads as a fact, and a dash reads as a question. `sa-kpi` renders `null` as
 * `—` and `0` as `0`, so the contract lines up with the component.
 */
export interface OverviewCount {
  value: number | null;
  permitted: boolean;
}

/**
 * A chart the server assembled, in nearly the shape `<app-chart>` eats.
 *
 * Nearly: the categories are not all display text. `productionByLine` sends
 * each line's ID, and `wasteByType` sends each type's stored `{ ar, en }` name
 * (or its code when it has none). The overview names both before drawing them.
 */
export interface OverviewChart {
  kind: 'bar' | 'column' | 'donut';
  categories: (string | LocalizedText)[];
  series: { name: string; data: number[] }[];
  unit?: 'number' | 'currency' | 'percent' | 'duration';
  /** The server already applied a top-N. **Do not re-sort.** */
  truncated?: boolean;
}

/**
 * Everything the landing page needs, from one request.
 *
 * It replaced eight paginated list calls whose rows were fetched and discarded
 * to read `pagination.total` off each. The endpoint declares no permissions and
 * reports them per key instead, so a narrow role gets a smaller object rather
 * than a 403.
 */
export interface FactoryOverview {
  generatedAt: string;
  window: { from: string; to: string };
  counts: {
    machinesDown: OverviewCount;
    pendingQc: OverviewCount;
    runningOrders: OverviewCount;
    expectedDeliveries: OverviewCount;
    items: OverviewCount;
    warehouses: OverviewCount;
    users: OverviewCount;
    roles: OverviewCount;
  };
  charts: {
    productionByLine: OverviewChart | null;
    wasteByType: OverviewChart | null;
  };
}
