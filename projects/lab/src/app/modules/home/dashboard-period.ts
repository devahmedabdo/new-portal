/**
 * The windows the dashboard offers, as the instants the API wants.
 *
 * Each is LOCAL midnight to local midnight, computed here because only the
 * browser knows the lab's clock: `to` is the midnight after the last day
 * (exclusive), so "today" is today's midnight → tomorrow's.
 */
export type DashboardPreset = 'today' | 'week' | 'month' | 'thisMonth' | 'lastMonth' | 'quarter' | 'thisYear';

export const DASHBOARD_PRESETS: readonly DashboardPreset[] = [
  'today',
  'week',
  'month',
  'thisMonth',
  'lastMonth',
  'quarter',
  'thisYear',
];

export interface PeriodWindow {
  from: Date;
  to: Date;
}

const midnight = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const plusDays = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** The window a preset names, relative to `now`. */
export function presetWindow(preset: DashboardPreset, now: Date = new Date()): PeriodWindow {
  const tomorrow = plusDays(midnight(now), 1);
  switch (preset) {
    case 'today':
      return { from: midnight(now), to: tomorrow };
    case 'week':
      return { from: plusDays(tomorrow, -7), to: tomorrow };
    case 'month':
      return { from: plusDays(tomorrow, -30), to: tomorrow };
    case 'quarter':
      return { from: plusDays(tomorrow, -90), to: tomorrow };
    case 'thisMonth':
      return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: tomorrow };
    case 'lastMonth':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1),
        to: new Date(now.getFullYear(), now.getMonth(), 1),
      };
    case 'thisYear':
      return { from: new Date(now.getFullYear(), 0, 1), to: tomorrow };
  }
}

/** The browser's own zone, which the server cuts the day buckets in. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
