import { EntityMeta, LocalizedText, ObjectId } from '../../../core/models/lis.models';
import {
  AlertStatus,
  NotificationChannel,
  ResultFlag,
  ResultStatus,
} from '../../../core/models/lis.enums';
import { ResultReferenceRange } from '../../reference-profiles/data-access/reference-profiles.models';

export type { ResultReferenceRange };

/**
 * Results (API guide section 5.6) and the critical alerts they raise
 * (section 5.7).
 */

/** One measured parameter inside a result. */
export interface ResultItem {
  parameter: ObjectId | { _id: ObjectId; name: LocalizedText; unit?: string | null };
  /** Always a STRING on the wire, for numeric and text parameters alike. */
  value: string;
  /** Set by the backend when `value` parsed as a number. */
  numericValue?: number | null;
  /**
   * Computed server-side against the interval that matched this patient and
   * this visit's sample context. Never sent by the client — a submitted flag is
   * ignored.
   */
  flag: ResultFlag;
  /**
   * A COPY of the interval the value was actually judged against, frozen at
   * evaluation time (API guide section 13).
   *
   * Show THIS, not the parameter's current configuration: if the lab later edits
   * the profile or its numbers, a report printed a year ago must still show the
   * interval the result was judged against.
   */
  referenceRange?: ResultReferenceRange | null;
}

export interface ResultRow extends EntityMeta {
  visitItem: ObjectId;
  status: ResultStatus;
  items: ResultItem[];
  performedBy?: ObjectId | { _id: ObjectId; username: string } | null;
  performedAt?: string | null;
  verifiedBy?: ObjectId | { _id: ObjectId; username: string } | null;
  verifiedAt?: string | null;
  /** True once a result has been re-posted over an earlier one. */
  isAmended: boolean;
  notes?: string | null;
}

/**
 * `POST /results/visit-items/:itemId`. Posting again for an item that already
 * has a result AMENDS it (`isAmended: true`) and clears any prior
 * verification; amending an already-verified item is rejected with 400.
 */
export interface ResultPayload {
  /** At least one entry. */
  items: { parameterId: ObjectId; value: string }[];
  notes?: string | null;
}

/** `PATCH /results/:id/verify` — supervisor sign-off. */
export interface VerifyPayload {
  notes?: string | null;
}

// ----- critical alerts --------------------------------------------------------

/**
 * The regulatory audit trail (CAP / ISO 15189): proof that the lab notified
 * someone about a life-threatening value — when, by whom, through which
 * channel.
 */
export interface CriticalAlertRow extends EntityMeta {
  result?: ObjectId | null;
  visitItem?: ObjectId | null;
  visit?: ObjectId | { _id: ObjectId; code: string } | null;
  patient?: ObjectId | { _id: ObjectId; name: string; code: string; phone?: string } | null;
  parameter?: ObjectId | { _id: ObjectId; name: LocalizedText; unit?: string | null } | null;
  value?: string | null;
  flag?: ResultFlag | null;
  status: AlertStatus;
  channel?: NotificationChannel | null;
  receivedByName?: string | null;
  acknowledgedAt?: string | null;
  acknowledgedBy?: ObjectId | { _id: ObjectId; username: string } | null;
  notes?: string | null;
}

/** We reached someone — `receivedByName` records who took the call. */
export interface AcknowledgePayload {
  channel: NotificationChannel;
  receivedByName: string;
  notes?: string | null;
}

/** We tried and could not reach anyone — the note is required. */
export interface MarkFailedPayload {
  notes: string;
}

/** A result can only be signed off once something has been entered. */
export function canVerify(result: ResultRow | null | undefined): boolean {
  return !!result && result.status !== 'pending' && result.status !== 'verified';
}

/** The parameter id, whether the item embeds the record or just the id. */
export function resultParameterId(item: ResultItem): ObjectId {
  return typeof item.parameter === 'string' ? item.parameter : item.parameter._id;
}

/**
 * The alert's patient and parameter, when the list populated them. Both fields
 * are `id | record` unions, so a template cannot reach into them directly —
 * these mirror `visitPatient()` in the visits models.
 */
export function alertPatient(
  alert: CriticalAlertRow | null | undefined,
): { _id: ObjectId; name: string; code: string; phone?: string } | null {
  const value = alert?.patient;
  return value && typeof value !== 'string' ? value : null;
}

export function alertParameter(
  alert: CriticalAlertRow | null | undefined,
): { _id: ObjectId; name: LocalizedText; unit?: string | null } | null {
  const value = alert?.parameter;
  return value && typeof value !== 'string' ? value : null;
}
