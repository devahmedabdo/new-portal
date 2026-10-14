import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';
import { ToleranceMode } from '../../manufacturing/data-access/manufacturing.models';

/**
 * Quality control — the laboratory, and the gate it puts on shipping.
 *
 * ## The idea this area rests on
 *
 * **Arithmetic and judgement are two different facts, and both are shown.** The
 * readings say pass or fail; the inspector says approved, rejected or held. They
 * differ every week — a reel a hair outside its gsm band is released on
 * concession — and a screen that showed only one would hide the fact that
 * somebody decided against the numbers. So the list has BOTH columns.
 *
 * ## The bounds on a reading are a snapshot, not a lookup
 *
 * A quality parameter is editable, unlike a recipe, which is superseded. Every
 * line carries the bounds it was judged against, and the screen evaluates from
 * the LINE — never from the parameter as it stands now. Reading today's limits
 * would re-judge last month's reel, which is the bug the snapshot exists to
 * prevent.
 */

export type QualityInspectionStatus = 'draft' | 'completed';
export type QualityDecision = 'approved' | 'rejected' | 'quarantined';
export type LineVerdict = 'pass' | 'fail';

/** One reading, with the bound it was measured against copied onto it. */
export interface QualityInspectionLine {
  qualityParameterId: ObjectId;
  value: number;

  // ── the snapshot ──
  toleranceMode: ToleranceMode;
  target?: number | null;
  tolerance?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string | null;
  wasRequired: boolean;

  /** Attached by the server on a detail read. Never stored. */
  result?: LineVerdict;
  notes?: string | null;
}

export interface QualityInspectionRow extends SoftDeletable {
  code: string;
  lotId: ObjectId;
  lot?: {
    _id: ObjectId;
    code: string;
    lotType?: string;
    qcStatus?: string;
    warehouseId?: ObjectId;
  } | null;
  itemId: ObjectId;
  item?: { _id: ObjectId; code: string; name: LocalizedText } | null;
  productionRunId?: ObjectId | null;
  inspectedAt: string;
  inspectedBy?: ObjectId | null;
  lines: QualityInspectionLine[];
  inspectionStatus: QualityInspectionStatus;
  /** What the inspector concluded — NOT what the readings say. */
  decision?: QualityDecision | null;
  decisionReason?: string | null;
  completedAt?: string | null;
  grade?: string | null;
  notes?: string | null;

  /** Derived server-side on a detail read. */
  overallResult?: LineVerdict;
}

export interface QualityInspectionPayload {
  code?: string;
  lotId: ObjectId;
  productionRunId?: ObjectId;
  inspectedAt?: string;
  inspectedBy?: ObjectId;
  /** The bounds are absent: the server snapshots them from the parameter. */
  lines?: { qualityParameterId: ObjectId; value: number; notes?: string }[];
  grade?: string;
  notes?: string;
}

export interface CompleteInspectionPayload {
  decision: QualityDecision;
  decisionReason?: string;
  grade?: string;
}

export interface QualityInspectionEnums {
  statuses: QualityInspectionStatus[];
  decisions: QualityDecision[];
}

/** The decision standing for a lot, with the readings behind it. */
export interface QualityCertificate {
  lot: {
    _id: ObjectId;
    code: string;
    itemId: ObjectId;
    qcStatus: string;
    producedAt?: string | null;
  };
  inspection: QualityInspectionRow;
}

export interface QualitySetting {
  blockUnapprovedDelivery: boolean;
  blockPendingDelivery: boolean;
  notes?: string | null;
}

/**
 * Does a value sit inside the bound it was judged against?
 *
 * **Mirrors `evaluateLine` on the server, and reads the LINE's own snapshot** —
 * never the parameter as it stands now. Two copies of this comparison are two
 * chances to judge the same reel differently, so the shapes are kept identical
 * on purpose; if one changes, so must the other.
 */
export function evaluateLine(
  line: Pick<
    QualityInspectionLine,
    'value' | 'toleranceMode' | 'target' | 'tolerance' | 'minValue' | 'maxValue'
  >,
): LineVerdict {
  const value = Number(line.value);

  switch (line.toleranceMode) {
    case 'symmetric': {
      if (line.target == null) return 'pass';
      const spread = Number(line.tolerance ?? 0);
      return Math.abs(value - Number(line.target)) <= spread ? 'pass' : 'fail';
    }
    case 'range': {
      if (line.minValue == null || line.maxValue == null) return 'pass';
      return value >= Number(line.minValue) && value <= Number(line.maxValue)
        ? 'pass'
        : 'fail';
    }
    case 'minimum':
      if (line.minValue == null) return 'pass';
      return value >= Number(line.minValue) ? 'pass' : 'fail';
    case 'maximum':
      if (line.maxValue == null) return 'pass';
      return value <= Number(line.maxValue) ? 'pass' : 'fail';
    default:
      return 'pass';
  }
}

/** The verdict for a whole sheet: any failed reading fails it. */
export function overallResultOf(
  lines: QualityInspectionLine[] | undefined,
): LineVerdict {
  return (lines ?? []).some((line) => evaluateLine(line) === 'fail')
    ? 'fail'
    : 'pass';
}

/**
 * How a line's bound reads on screen — from the SNAPSHOT.
 *
 * Deliberately not `toleranceLabel` from the manufacturing models: that one
 * takes a parameter, and using it here would print today's limits beside a
 * reading taken against last month's.
 */
export function lineBoundLabel(line: QualityInspectionLine): string {
  const unit = line.unit ? ` ${line.unit}` : '';
  switch (line.toleranceMode) {
    case 'symmetric':
      return line.target == null
        ? '—'
        : `${line.target} ± ${line.tolerance ?? 0}${unit}`;
    case 'range':
      return line.minValue == null || line.maxValue == null
        ? '—'
        : `${line.minValue} – ${line.maxValue}${unit}`;
    case 'minimum':
      return line.minValue == null ? '—' : `≥ ${line.minValue}${unit}`;
    case 'maximum':
      return line.maxValue == null ? '—' : `≤ ${line.maxValue}${unit}`;
    default:
      return '—';
  }
}

/** Drafts only — a completed inspection is what the laboratory signed. */
export function inspectionIsEditable(
  row: Pick<QualityInspectionRow, 'inspectionStatus'>,
): boolean {
  return row.inspectionStatus === 'draft';
}

export function canCompleteInspection(
  row: Pick<QualityInspectionRow, 'inspectionStatus'>,
): boolean {
  return row.inspectionStatus === 'draft';
}

/**
 * Does this decision contradict the readings?
 *
 * Mirrors the server's rule, which requires a reason when it does. Checked on
 * the form so the requirement appears as the inspector picks the decision,
 * rather than as a 422 after they press save.
 */
export function decisionContradictsReadings(
  overall: LineVerdict,
  decision: QualityDecision | null | undefined,
): boolean {
  if (!decision) return false;
  return (
    (overall === 'fail' && decision === 'approved') ||
    (overall === 'pass' && decision === 'rejected')
  );
}

export function verdictTone(verdict: LineVerdict | undefined): 'success' | 'error' {
  return verdict === 'fail' ? 'error' : 'success';
}

export function decisionTone(
  decision: QualityDecision | null | undefined,
): 'neutral' | 'success' | 'warning' | 'error' {
  switch (decision) {
    case 'approved':
      return 'success';
    case 'rejected':
      return 'error';
    case 'quarantined':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function inspectionTone(
  status: QualityInspectionStatus,
): 'neutral' | 'success' {
  return status === 'completed' ? 'success' : 'neutral';
}
