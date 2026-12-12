import { VisitStatus } from '../../../core/models/lis.enums';
import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';

/**
 * A doctor who refers patients — `GET /doctors`. See the backend's
 * `modules/labs/doctors/FRONTEND.md`.
 *
 * ONE name, never `{ ar, en }`. Names are matched trimmed, spaces collapsed and
 * case ignored, and two live doctors never share one: a clash is a 422 at `name`.
 */
export interface DoctorRow extends SoftDeletable {
  name: string;
  specialty?: string | null;
  phone?: string | null;
  notes?: string | null;
  /** Commission on the visits he refers — OFF until a laboratory switches it on. */
  commissionEnabled?: boolean;
  /** Percent of each referred visit's invoice, after its discount and before tax; 0 while off. */
  commissionRate?: number;
  /** His assistant — the clinic's nurse or secretary who sends his patients. */
  assistantName?: string | null;
  assistantPhone?: string | null;
  /** The assistant's own commission, paid ON TOP of his — off until switched on. */
  assistantCommissionEnabled?: boolean;
  assistantCommissionType?: AssistantCommissionType;
  /** The percentage (at most 100) or the amount per visit, by the type; 0 while off. */
  assistantCommissionValue?: number;
}

/** How his assistant is paid: a percentage of the visit's invoice (his base), or a fixed amount per visit. */
export type AssistantCommissionType = 'percent' | 'fixed';
export const ASSISTANT_COMMISSION_TYPES: readonly AssistantCommissionType[] = ['percent', 'fixed'];

/**
 * `POST /doctors`, `PATCH /doctors/:id`. `null` clears an optional field.
 * Commission on needs a rate above 0 — the server refuses it at `commissionRate`.
 */
export interface DoctorPayload {
  name: string;
  specialty?: string | null;
  phone?: string | null;
  notes?: string | null;
  commissionEnabled?: boolean;
  commissionRate?: number;
  /** On needs a name (422 at `assistantName`) and a value above 0 (422 at `assistantCommissionValue`). */
  assistantName?: string | null;
  assistantPhone?: string | null;
  assistantCommissionEnabled?: boolean;
  assistantCommissionType?: AssistantCommissionType;
  assistantCommissionValue?: number;
}

/** The period a doctor's page reads: instants, and the zone its months are cut in. */
export interface DoctorPeriod {
  from: string;
  to: string;
  tz: string;
}

/** One month of his referrals — `billed` and `commission` only when `money`. */
export interface DoctorStatsMonth {
  /** `YYYY-MM` in the period's zone. */
  month: string;
  visits: number;
  billed?: number;
  commission?: number;
  /** What his assistant earned on the same visits. */
  assistantCommission?: number;
}

/**
 * `GET /doctors/:id/stats`. Money — billed and commission — comes only to a
 * caller with `invoices:view` (`money: true`); the counts come to everyone who
 * sees doctors. Commission is the rate each visit was REGISTERED at, times its
 * invoice after discount and before tax; a cancelled visit counts nowhere.
 */
export interface DoctorStats {
  doctor: Pick<
    DoctorRow,
    | '_id'
    | 'name'
    | 'specialty'
    | 'phone'
    | 'commissionEnabled'
    | 'commissionRate'
    | 'assistantName'
    | 'assistantPhone'
    | 'assistantCommissionEnabled'
    | 'assistantCommissionType'
    | 'assistantCommissionValue'
  >;
  period: DoctorPeriod;
  money: boolean;
  totals: { visits: number; patients: number; billed?: number; commission?: number; assistantCommission?: number };
  monthly: DoctorStatsMonth[];
  topTests: { _id: ObjectId; name: LocalizedText | null; code: string | null; count: number }[];
}

/** One visit he referred — `rate`, `base` and `commission` only when `money`. */
export interface DoctorReferralRow {
  visit: ObjectId;
  code: string;
  createdAt: string;
  patient: { _id: ObjectId; name: string; code?: string } | null;
  visitStatus: VisitStatus;
  rate?: number;
  /** The invoice after its discount, before tax — what the rate is a share of. */
  base?: number;
  commission?: number;
  /** His assistant's percentage, or fixed amount, this visit was registered at — and what it earned. */
  assistantRate?: number;
  assistantFee?: number;
  assistantCommission?: number;
}

/** `GET /doctors/:id/referrals` — newest first. */
export interface DoctorReferrals {
  data: DoctorReferralRow[];
  pagination: { page: number; per: number; total: number };
  money: boolean;
}
