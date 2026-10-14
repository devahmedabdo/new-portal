/**
 * `GET /dashboard` — see `apps/tenant/src/modules/dashboard/FRONTEND.md`.
 *
 * Every block is OPTIONAL on purpose: the server leaves out whatever the
 * caller's role may not see (`payments` without `payments:view`), so a
 * missing key means "not yours to see" and never zero. Render a block only
 * when it is present.
 */
import { LocalizedText } from '@space/core-translate';

import { ObjectId } from '../../../core/models/lis.models';

export type DashboardBucket = 'day' | 'month';
export type DashboardScope = 'tenant' | 'branches' | 'branch';

/** A figure for the window, the one before it, and the change as a ratio (0.25 = +25%). */
export interface Compared {
  total: number;
  previous: number;
  /** Null when the previous window had nothing — show no delta rather than "+∞". */
  change: number | null;
}

export interface DashboardVisits extends Compared {
  /** Urgent + critical priority. */
  urgent: number;
  series: number[];
  byStatus: { status: string; count: number }[];
  /** Rows Sunday → Saturday, columns hour 0 → 23, in the zone that was sent. */
  heatmap: number[][];
  topDoctors: { _id: ObjectId; name: string | null; count: number }[];
  /** `revenue` at order-time price, present only with `invoices:view`. */
  /** `name` as the test definition stores it — a plain string, or `{ ar, en }` on older labs. */
  topTests: { _id: ObjectId; name: string | LocalizedText | null; code: string | null; count: number; revenue?: number }[];
}

export interface DashboardResults {
  verified: number;
  previous: number;
  change: number | null;
  /** Ordered → verified. Null with nothing verified in the window. */
  turnaround: { averageHours: number; onTimeRate: number } | null;
}

export interface DashboardInvoices extends Compared {
  count: number;
  discount: number;
  insurance: number;
  /** Tax billed in the window. Absent from an API older than the tax engine. */
  tax?: number;
  series: number[];
}

export type PaymentMethodKey = 'cash' | 'card' | 'bank_transfer' | 'insurance';

export interface DashboardPayments extends Compared {
  count: number;
  series: number[];
  byMethod: { method: PaymentMethodKey; amount: number; count: number }[];
}

export interface DashboardExpenses extends Compared {
  series: number[];
}

export interface DashboardOverview {
  range: {
    from: string;
    to: string;
    tz: string;
    bucket: DashboardBucket;
    /** `2026-09-27` per day, `2026-09` per month — every `series` is laid on these. */
    keys: string[];
    previous: { from: string; to: string };
  };
  branch: ObjectId | null;
  scope: DashboardScope;
  /** Right now, whatever the window. */
  now: {
    awaitingCollection?: number;
    inProgress?: number;
    awaitingVerification?: number;
    openAlerts?: number;
    unpaid?: { count: number; amount: number };
  };
  visits?: DashboardVisits;
  /** Laboratory-wide always: a patient belongs to no branch. */
  /** `series`: new registrations per bucket — absent from an API older than the tiles' charts. */
  patients?: Compared & { tenantWide: true; series?: number[] };
  results?: DashboardResults;
  invoices?: DashboardInvoices;
  payments?: DashboardPayments;
  expenses?: DashboardExpenses;
}

export interface DashboardQuery {
  /** Local midnight of the first day, as an instant. */
  from: string;
  /** Local midnight AFTER the last day — exclusive. */
  to: string;
  tz: string;
  branchId?: ObjectId | null;
}
