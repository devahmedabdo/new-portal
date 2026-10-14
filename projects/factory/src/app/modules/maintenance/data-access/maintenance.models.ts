import {
  LocalizedText,
  ObjectId,
  SoftDeletable,
} from '../../../core/models/erp.models';

// ── downtime reasons ────────────────────────────────────────────────────────

export type DowntimeCategory =
  | 'mechanical'
  | 'electrical'
  | 'process'
  | 'material'
  | 'quality'
  | 'changeover'
  | 'utility'
  | 'planned_maintenance'
  | 'external'
  | 'other';

export interface DowntimeReasonRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  category: DowntimeCategory;
  /**
   * **The flag that changes every calculation.**
   *
   * Planned downtime leaves the availability DENOMINATOR rather than counting
   * against the machine. Classifying a booked maintenance window as unplanned
   * charges it twice — the machine neither ran nor was excused — so a mill that
   * maintains its plant scores worse than one that never stops.
   *
   * The form must say that plainly beside the switch, not present it as a
   * neutral preference.
   */
  isPlanned: boolean;
  /** Advisory only: a screen uses it to prompt for a work order. Not enforced. */
  suggestsMaintenance: boolean;
  description?: string;
  isActive: boolean;
}

export interface DowntimeReasonPayload {
  code?: string;
  name?: LocalizedText;
  category?: DowntimeCategory;
  isPlanned?: boolean;
  suggestsMaintenance?: boolean;
  description?: string;
  isActive?: boolean;
}

// ── stoppages ───────────────────────────────────────────────────────────────

/**
 * What the machine was worth when the stoppage closed.
 *
 * Snapshotted server-side so a later rate change cannot re-price history —
 * phase 5's rule for a quality parameter's bounds and phase 8's for a cost
 * component's rate. **Absent on an open event**, which has no duration yet and
 * therefore no cost yet.
 */
export interface DowntimeMachineSnapshot {
  hourlyRate?: number;
  capacityPerHour?: number;
}

/**
 * One stoppage.
 *
 * **There is no status column.** Open means `endedAt` is absent — a stored state
 * beside the field that decides it would be two facts free to disagree. Duration
 * and cost are likewise derived and never stored, so never send one.
 */
export interface DowntimeEventRow extends SoftDeletable {
  code: string;
  machineId: ObjectId;
  machine?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    productionLineId?: ObjectId;
    hourlyRate?: number;
    capacityPerHour?: number;
  } | null;
  reasonId: ObjectId;
  reason?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    category: DowntimeCategory;
    isPlanned: boolean;
  } | null;
  startedAt: string;
  /** Absent means the machine is still down. */
  endedAt?: string | null;
  productionRunId?: ObjectId | null;
  reportedById?: ObjectId | null;
  reportedBy?: { _id: ObjectId; code: string; name: string } | null;
  machineSnapshot?: DowntimeMachineSnapshot | null;
  maintenanceOrderId?: ObjectId | null;
  notes?: string | null;
}

/** A row from `/downtime-events/open`, with a live elapsed figure. */
export interface OpenDowntimeRow extends DowntimeEventRow {
  /**
   * Minutes since it started, computed per request.
   *
   * Deliberately not stored: a duration written down while the machine is still
   * stopped is stale the moment after it is written.
   */
  elapsedMinutes: number;
}

export interface DowntimeEventPayload {
  code?: string;
  machineId?: ObjectId;
  reasonId?: ObjectId;
  startedAt?: string;
  endedAt?: string;
  productionRunId?: ObjectId;
  reportedById?: ObjectId;
  notes?: string;
}

// ── maintenance orders ──────────────────────────────────────────────────────

export type MaintenanceType =
  | 'preventive'
  | 'corrective'
  | 'predictive'
  | 'inspection';

export type MaintenancePriority = 'low' | 'medium' | 'high' | 'critical';

/**
 * `maintenanceStatus`, never `status` — that is the soft-delete lifecycle every
 * ERP record carries, and both can be true of one row at once.
 */
export type MaintenanceStatus =
  | 'draft'
  | 'scheduled'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

/**
 * One spare part.
 *
 * **Never send `unitCost`.** The ledger stamps it from the item's moving average
 * at the moment of issue; a figure sent from a form would be a second opinion
 * about what the bearing cost.
 */
export interface MaintenancePart {
  itemId: ObjectId;
  quantity: number;
  warehouseId: ObjectId;
  lotId?: ObjectId | null;
  /** Read back from the posted movement after completion. */
  unitCost?: number;
  notes?: string;
  item?: { _id: ObjectId; code: string; name: LocalizedText } | null;
}

export interface MaintenanceOrderRow extends SoftDeletable {
  code: string;
  machineId: ObjectId;
  machine?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    productionLineId?: ObjectId;
  } | null;
  maintenanceType: MaintenanceType;
  priority: MaintenancePriority;
  maintenanceStatus: MaintenanceStatus;
  description: string;
  scheduledFor?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  downtimeEventId?: ObjectId | null;
  downtimeEvent?: {
    _id: ObjectId;
    code: string;
    startedAt: string;
    endedAt?: string;
  } | null;
  assignedToIds: ObjectId[];
  parts: MaintenancePart[];
  workPerformed?: string | null;
  labourHours: number;
  labourRate: number;
  externalCost: number;
  /** Recomputed from the posted movement. Never a running counter. */
  partsCost: number;
  stockMovementId?: ObjectId | null;
  notes?: string | null;
}

export interface MaintenanceOrderPayload {
  code?: string;
  machineId?: ObjectId;
  maintenanceType?: MaintenanceType;
  priority?: MaintenancePriority;
  /** Only the editable three are reachable by PATCH. */
  maintenanceStatus?: 'draft' | 'scheduled' | 'in_progress';
  description?: string;
  scheduledFor?: string;
  startedAt?: string;
  downtimeEventId?: ObjectId;
  assignedToIds?: ObjectId[];
  parts?: Omit<MaintenancePart, 'unitCost' | 'item'>[];
  workPerformed?: string;
  labourHours?: number;
  labourRate?: number;
  externalCost?: number;
  notes?: string;
}

export interface CompleteMaintenancePayload {
  completedAt?: string;
  workPerformed?: string;
  labourHours?: number;
  labourRate?: number;
  externalCost?: number;
}

// ── reports ─────────────────────────────────────────────────────────────────

export interface MachineUtilisationRow {
  machineId: ObjectId;
  code: string;
  name: LocalizedText;
  productionLineId?: ObjectId;
  windowMinutes: number;
  plannedDowntimeMinutes: number;
  unplannedDowntimeMinutes: number;
  totalDowntimeMinutes: number;
  /** `window − planned`. What the machine was actually expected to run. */
  scheduledMinutes: number;
  /** `(scheduled − unplanned) / scheduled`, 0–1. Null when nothing was scheduled. */
  availability: number | null;
  /**
   * From the production RUNS, sourced independently of downtime.
   *
   * NOT `scheduled − downtime`. Deriving it would make utilisation a restatement
   * of availability, and it is their disagreement that is informative.
   */
  runMinutes: number;
  /** `runMinutes / window`, 0–1. */
  utilisation: number | null;
  /** **An estimate**: unplanned hours × nameplate capacity. Label it as one. */
  estimatedLostProduction: number;
  downtimeCost: number;
  stoppages: number;
  /** Mean repair time. Full durations, unplanned only. */
  mttrMinutes: number | null;
}

export interface UtilisationReport {
  from: string;
  to: string;
  windowMinutes: number;
  rows: MachineUtilisationRow[];
  totals: {
    plannedDowntimeMinutes: number;
    unplannedDowntimeMinutes: number;
    runMinutes: number;
    downtimeCost: number;
    estimatedLostProduction: number;
    availability: number | null;
  };
}

export interface DowntimeParetoRow {
  reasonId: ObjectId;
  code: string;
  name: LocalizedText;
  category: DowntimeCategory;
  isPlanned: boolean;
  events: number;
  minutes: number;
  cost: number;
  /** Share of total downtime, 0–1. The rows sum to 1. */
  share: number;
}

export interface ParetoReport {
  from: string;
  to: string;
  totalMinutes: number;
  rows: DowntimeParetoRow[];
}

export interface MaintenanceSummaryRow {
  maintenanceType: MaintenanceType;
  orders: number;
  labourHours: number;
  partsCost: number;
  labourCost: number;
  externalCost: number;
  totalCost: number;
}

export interface MaintenanceSummaryReport {
  from: string;
  to: string;
  rows: MaintenanceSummaryRow[];
  totals: {
    orders: number;
    totalCost: number;
    /** Null rather than 0 when nothing was spent at all. */
    preventiveShare: number | null;
  };
}

// ── derived, mirrored from the server ───────────────────────────────────────

/**
 * How long a stoppage lasted, in minutes — or how long it has lasted so far.
 *
 * Mirrors the server, which stores nothing. `asOf` exists so a list can compute
 * every row against one clock rather than drifting a second between the first
 * row and the last.
 */
export function durationMinutes(
  event: Pick<DowntimeEventRow, 'startedAt' | 'endedAt'>,
  asOf: Date = new Date(),
): number {
  const start = new Date(event.startedAt).getTime();
  const end = event.endedAt ? new Date(event.endedAt).getTime() : asOf.getTime();
  return Math.max(0, Math.round((end - start) / 60000));
}

/** A machine is down exactly when it has an open stoppage. */
export function isOpen(
  event: Pick<DowntimeEventRow, 'endedAt'> | null | undefined,
): boolean {
  return !!event && !event.endedAt;
}

/**
 * Minutes as `3h 25m` — never as a decimal.
 *
 * "3.42 hours" is a number nobody on a factory floor can act on, and rounding it
 * to "3.4" quietly loses five minutes on every row of a Pareto.
 */
export function formatDuration(minutes: number | null | undefined): string {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest}m`;
  if (!rest) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

/** A 0–1 ratio as a percentage string, or a dash when it is null. */
export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined) return '—';
  return `${Math.round(Number(ratio) * 1000) / 10}%`;
}

/**
 * The tone for an availability figure.
 *
 * The bands are conventional for this industry — 85% is the usual line between
 * "acceptable" and "investigate". A null reads neutral: nothing was scheduled,
 * which is neither good nor bad.
 */
export function availabilityTone(
  ratio: number | null | undefined,
): 'success' | 'warning' | 'error' | 'neutral' {
  if (ratio === null || ratio === undefined) return 'neutral';
  if (ratio >= 0.85) return 'success';
  if (ratio >= 0.7) return 'warning';
  return 'error';
}

export function maintenanceTone(
  status: MaintenanceStatus,
): 'success' | 'warning' | 'error' | 'neutral' | 'primary' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'in_progress':
      return 'primary';
    case 'scheduled':
      return 'warning';
    case 'cancelled':
      return 'error';
    default:
      return 'neutral';
  }
}

export function priorityTone(
  priority: MaintenancePriority,
): 'success' | 'warning' | 'error' | 'neutral' {
  switch (priority) {
    case 'critical':
      return 'error';
    case 'high':
      return 'warning';
    case 'low':
      return 'neutral';
    default:
      return 'success';
  }
}

/** Only a plan may be edited; the two commit paths have their own endpoints. */
export function maintenanceIsEditable(
  order: Pick<MaintenanceOrderRow, 'maintenanceStatus'> | null | undefined,
): boolean {
  return (
    !!order &&
    ['draft', 'scheduled', 'in_progress'].includes(order.maintenanceStatus)
  );
}

/**
 * What a completed order cost, all in.
 *
 * The three parts are summed here for a total and shown apart everywhere else:
 * "we spent forty thousand on maintenance" is a useless sentence, and "thirty of
 * it went to one contractor" is the beginning of a negotiation.
 */
export function orderTotalCost(
  order: Pick<
    MaintenanceOrderRow,
    'partsCost' | 'labourHours' | 'labourRate' | 'externalCost'
  >,
): number {
  const labour = Number(order.labourHours ?? 0) * Number(order.labourRate ?? 0);
  return (
    Math.round(
      (Number(order.partsCost ?? 0) + labour + Number(order.externalCost ?? 0)) *
        100,
    ) / 100
  );
}
