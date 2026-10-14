import { Range } from '@space/ui';

/**
 * The date ranges every REPORT in this app offers, replacing the picker's
 * shipped list.
 *
 * ## Why the shipped defaults are wrong here
 *
 * They are day-scale — today, yesterday, the last seven days — which suit a
 * log. A report is read by the MONTH: a supplier is reviewed monthly, a trial
 * balance is drawn at a month or year end, and "last 7 days" on a yard that
 * takes three deliveries a week is a sample too small to conclude anything
 * from.
 *
 * ## Why it lives here rather than on a page
 *
 * It began on the supplier-quality report and the accounting reports needed the
 * same five. Two copies of a list of periods is two places for "this quarter"
 * to start on a different day — and a quarter boundary that disagrees between
 * two reports is the kind of difference nobody notices until the figures are
 * being reconciled.
 *
 * Register it per page rather than globally:
 *
 * ```ts
 * providers: [provideDatepicker({ ranges: REPORT_RANGES }), DatepickerService]
 * ```
 *
 * `DatepickerService` is listed beside it deliberately — the provider sets the
 * config, and without a page-scoped service the picker resolves the ROOT one
 * and shows the shipped list anyway.
 *
 * ## Dates, not strings
 *
 * `Range` is `{ from: Date; to: Date; label }`. The picker formats them on the
 * way into the control, so a range given as a string silently yields an
 * Invalid Date.
 *
 * They are computed at module load, which is right for a page a user opens and
 * uses: a session left open across midnight on the last day of a month would
 * offer yesterday's "this month". That is a reload away, and the alternative —
 * recomputing per render — makes the list a new array every change detection.
 */

const firstOfMonth = (offset = 0) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + offset, 1);
};

/** Day 0 of the next month IS the last day of this one. */
const lastOfMonth = (offset = 0) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
};

const firstOfQuarter = () => {
  const now = new Date();
  return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
};

export const REPORT_RANGES: Range[] = [
  {
    label: { ar: 'هذا الشهر', en: 'This month' },
    from: firstOfMonth(),
    to: lastOfMonth(),
  },
  {
    label: { ar: 'الشهر الماضي', en: 'Last month' },
    from: firstOfMonth(-1),
    to: lastOfMonth(-1),
  },
  {
    label: { ar: 'آخر 3 أشهر', en: 'Last 3 months' },
    from: firstOfMonth(-2),
    to: lastOfMonth(),
  },
  {
    label: { ar: 'هذا الربع', en: 'This quarter' },
    from: firstOfQuarter(),
    to: lastOfMonth(),
  },
  {
    label: { ar: 'هذه السنة', en: 'This year' },
    from: new Date(new Date().getFullYear(), 0, 1),
    to: lastOfMonth(),
  },
];
