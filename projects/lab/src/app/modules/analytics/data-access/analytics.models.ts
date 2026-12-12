/**
 * The reports' contract — `GET /analytics/<report>`. Every report answers in
 * the same envelope; what differs is the rows' fields, which the catalogue
 * (`analytics-catalog.ts`) names column by column.
 *
 * See `apps/lab/src/modules/analytics/FRONTEND.md` on the backend.
 */

export const ANALYTICS_REPORT_KEYS = [
  'revenue',
  'collections',
  'outstanding',
  'insurance',
  'discounts',
  'doctors',
  'assistants',
  'tests',
  'turnaround',
  'patients',
  'staff',
  'cancellations',
  'critical',
] as const;

export type AnalyticsReportKey = (typeof ANALYTICS_REPORT_KEYS)[number];

/** What a report is asked for: a window of instants, the zone its days are cut in, a branch, a grouping. */
export interface AnalyticsQuery {
  from: string;
  to: string;
  tz: string;
  branchId?: string | null;
  groupBy: string;
  /** One test — the tests report only (`filters: ['test']`). */
  testId?: string | null;
}

/** A row's figures and the fields that name it; `key: 'none'` is the "no doctor / no branch" row. */
export type AnalyticsRow = Record<string, any> & { key: string; label?: unknown };

export interface AnalyticsReport {
  report: AnalyticsReportKey;
  period: { from: string; to: string; tz: string; bucket: 'day' | 'month'; keys: string[] };
  branch: string | null;
  scope: 'tenant' | 'branches' | 'branch';
  groupBy: string;
  /** False when the caller may not see this report's money: those fields are ABSENT, never 0. */
  money: boolean;
  totals: Record<string, number | null>;
  rows: AnalyticsRow[];
  /** The table stops at 1,000 rows; the totals still count every record. */
  truncated: boolean;
  /** The tests report names the one test asked for (`testId`); null when none was. */
  test?: { _id: string; name: unknown; code?: string | null } | null;
}
