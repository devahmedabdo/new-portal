import { DASHBOARD_PRESETS, DashboardPreset, localTimeZone, presetWindow } from '../home/dashboard-period';

/**
 * The windows a report offers: the dashboard's presets, and a range of days
 * picked by hand. Each becomes the instants the API wants — LOCAL midnight of
 * the first day to local midnight AFTER the last (`to` exclusive) — because
 * only the browser knows the laboratory's clock.
 */
export type AnalyticsPeriodKey = DashboardPreset | 'custom';

export const ANALYTICS_PERIODS: readonly AnalyticsPeriodKey[] = [...DASHBOARD_PRESETS, 'custom'];

/** The server answers at most this many days; a longer custom range is refused before it is sent. */
export const MAX_REPORT_DAYS = 400;

/** A hand-picked range, as the date picker writes it: local days, both ends included. */
export interface DayRange {
  from: string | null;
  to: string | null;
}

export interface AnalyticsWindow {
  from: string;
  to: string;
  tz: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The first and the last day a `YYYY-MM-DD` or `YYYY-MM` bucket covers, as a custom range; null for anything else. */
export function bucketDays(key: string | null | undefined): { from: string; to: string } | null {
  if (!key) return null;
  if (DAY.test(key)) return { from: key, to: key };
  const month = /^(\d{4})-(\d{2})$/.exec(key);
  if (!month) return null;
  // Day 0 of the next month is the last of this one.
  const last = new Date(Number(month[1]), Number(month[2]), 0).getDate();
  return { from: `${key}-01`, to: `${key}-${String(last).padStart(2, '0')}` };
}

export const isPeriodKey = (value: unknown): value is AnalyticsPeriodKey =>
  typeof value === 'string' && (ANALYTICS_PERIODS as readonly string[]).includes(value);

/** Local midnight of a `yyyy-MM-dd` day, `plus` days later. */
function midnightOf(day: string, plus = 0): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date + plus);
}

/** `yyyy-MM-dd` of a date in the browser's clock. */
export function dayOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The window a period names, or null for a custom range not yet complete, or
 * longer than the server answers. A range picked backwards is read forwards.
 */
export function analyticsWindow(
  key: AnalyticsPeriodKey,
  custom: DayRange | null,
  now: Date = new Date(),
  tz: string = localTimeZone(),
): AnalyticsWindow | null {
  if (key !== 'custom') {
    const window = presetWindow(key, now);
    return { from: window.from.toISOString(), to: window.to.toISOString(), tz };
  }
  if (!custom?.from || !custom.to || !DAY.test(custom.from) || !DAY.test(custom.to)) return null;
  const [first, last] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from];
  const from = midnightOf(first);
  const to = midnightOf(last, 1);
  if (Math.round((to.getTime() - from.getTime()) / 86_400_000) > MAX_REPORT_DAYS) return null;
  return { from: from.toISOString(), to: to.toISOString(), tz };
}

/** The days a preset covers, as a custom range — what the picker opens on when "custom" is chosen. */
export function presetDays(key: DashboardPreset, now: Date = new Date()): DayRange {
  const window = presetWindow(key, now);
  const last = new Date(window.to.getFullYear(), window.to.getMonth(), window.to.getDate() - 1);
  return { from: dayOf(window.from), to: dayOf(last) };
}
