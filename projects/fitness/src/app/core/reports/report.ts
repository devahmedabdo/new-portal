/**
 * The numbers behind the reports page — pure, so they are tested without a
 * browser.
 *
 * Two rules shape every series here:
 *
 * - **A day with nothing logged is missing, not zero.** A forgotten dinner
 *   is not a 0 kcal day, so nutrition figures average over LOGGED days and a
 *   bucket with none is `null` — a gap the chart steps over. A rest day is a
 *   gap too, so the training line runs session to session instead of
 *   plunging to zero between them; a WEEK without training, though, is a
 *   real 0 kg.
 * - **Six months are drawn weekly.** 180 daily points on a phone are noise;
 *   27 weekly ones are a trend. The range is widened to whole weeks counted
 *   back from today, so the last point is always the current week and the
 *   first is not a two-day stub that would read as a collapse.
 */
import { addDays, localDateKey, parseDateKey } from '../dates';
import { ExerciseLog, Macros, Meal, Measurement } from '../models';
import { DailyTargets } from '../nutrition/targets';
import { MacroKey, macroStatus, mealMacros } from '../nutrition/totals';
import { isLoggedSet, setVolume } from '../training/training';

export type ReportRange = 'week' | 'month' | 'thisMonth' | 'sixMonths';
export const REPORT_RANGES: readonly ReportRange[] = ['week', 'month', 'thisMonth', 'sixMonths'];

/** One point on a chart: a day, or a week of days. */
export interface Bucket {
  /** Its first day. */
  key: string;
  days: string[];
}

export interface ReportWindow {
  range: ReportRange;
  from: string;
  to: string;
  bucket: 'day' | 'week';
  days: string[];
  buckets: Bucket[];
}

/** Every day from `from` to `to`, inclusive. */
export function enumerateDays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

function weekly(days: string[]): Bucket[] {
  const buckets: Bucket[] = [];
  // From the end, so the last bucket always closes on today.
  for (let end = days.length; end > 0; end -= 7) {
    const chunk = days.slice(Math.max(0, end - 7), end);
    buckets.unshift({ key: chunk[0], days: chunk });
  }
  return buckets;
}

function windowOf(range: ReportRange, from: string, to: string): ReportWindow {
  const days = enumerateDays(from, to);
  const bucket = range === 'sixMonths' ? 'week' : 'day';
  return {
    range,
    from,
    to,
    bucket,
    days,
    buckets: bucket === 'day' ? days.map((day) => ({ key: day, days: [day] })) : weekly(days),
  };
}

/** The days a range covers, ending today. */
export function reportWindow(range: ReportRange, today: string = localDateKey()): ReportWindow {
  let from: string;
  switch (range) {
    case 'week':
      from = addDays(today, -6);
      break;
    case 'month':
      from = addDays(today, -29);
      break;
    case 'thisMonth':
      from = `${today.slice(0, 8)}01`;
      break;
    case 'sixMonths': {
      const start = parseDateKey(today);
      start.setMonth(start.getMonth() - 6);
      const days = enumerateDays(addDays(localDateKey(start), 1), today).length;
      from = addDays(today, -(Math.ceil(days / 7) * 7 - 1));
      break;
    }
  }
  return windowOf(range, from, today);
}

/** The same number of days immediately before — what "vs the previous period" compares with. */
export function previousWindow(window: ReportWindow): ReportWindow {
  const to = addDays(window.from, -1);
  return windowOf(window.range, addDays(to, -(window.days.length - 1)), to);
}

/** Each logged day's totals. Days without a meal are absent. */
export function dailyMacros(meals: readonly Meal[], days: readonly string[]): Map<string, Macros> {
  const wanted = new Set(days);
  const totals = new Map<string, Macros>();
  for (const meal of meals) {
    if (!wanted.has(meal.date)) continue;
    const m = mealMacros(meal);
    const day = totals.get(meal.date) ?? { calories: 0, protein: 0, carbs: 0, fat: 0 };
    totals.set(meal.date, {
      calories: day.calories + m.calories,
      protein: day.protein + m.protein,
      carbs: day.carbs + m.carbs,
      fat: day.fat + m.fat,
    });
  }
  return totals;
}

const round = (n: number, decimals: number) => Math.round(n * 10 ** decimals) / 10 ** decimals;

/** A macro per bucket, averaged over the bucket's LOGGED days; `null` where none was logged. */
export function nutritionSeries(meals: readonly Meal[], window: ReportWindow, key: MacroKey): (number | null)[] {
  const byDay = dailyMacros(meals, window.days);
  return window.buckets.map((bucket) => {
    const logged = bucket.days.map((day) => byDay.get(day)).filter((m): m is Macros => !!m);
    if (!logged.length) return null;
    const average = logged.reduce((sum, m) => sum + m[key], 0) / logged.length;
    return round(average, key === 'calories' ? 0 : 1);
  });
}

/** The last weighing in each bucket; `null` where there was none. */
export function weightSeries(measurements: readonly Measurement[], window: ReportWindow): (number | null)[] {
  return window.buckets.map((bucket) => {
    const days = new Set(bucket.days);
    const inBucket = measurements
      .filter((m) => m.weightKg !== null && days.has(m.date))
      .sort((a, b) => b.date.localeCompare(a.date));
    return inBucket[0]?.weightKg ?? null;
  });
}

/** Kilograms moved (or sets done) per bucket: a rest DAY is a gap, a week without training is 0. */
export function trainingSeries(logs: readonly ExerciseLog[], window: ReportWindow, key: 'volume' | 'sets'): (number | null)[] {
  const index = new Map<string, number>();
  window.buckets.forEach((bucket, i) => bucket.days.forEach((day) => index.set(day, i)));
  const totals = window.buckets.map(() => 0);
  const trained = window.buckets.map(() => false);
  for (const log of logs) {
    const i = index.get(log.date);
    if (i === undefined) continue;
    for (const set of log.sets) {
      if (!isLoggedSet(set)) continue;
      trained[i] = true;
      totals[i] += key === 'volume' ? setVolume(set) : 1;
    }
  }
  return totals.map((value, i) => (window.bucket === 'day' && !trained[i] ? null : Math.round(value)));
}

export interface ReportSummary {
  totalDays: number;
  /** Days with at least one meal. */
  loggedDays: number;
  average: Macros | null;
  /** Logged days that stayed within each limit — counted only when there is a target. */
  withinCalories: number;
  withinCarbs: number;
  withinFat: number;
  proteinMet: number;
  weightFirst: number | null;
  weightLast: number | null;
  weightChange: number | null;
  trainingDays: number;
  sets: number;
  volume: number;
}

export function summarizeReport(
  window: ReportWindow,
  data: { meals: readonly Meal[]; measurements: readonly Measurement[]; logs: readonly ExerciseLog[] },
  targets: DailyTargets | null,
): ReportSummary {
  const byDay = dailyMacros(data.meals, window.days);
  const logged = [...byDay.values()];
  const average = logged.length
    ? {
        calories: Math.round(logged.reduce((s, m) => s + m.calories, 0) / logged.length),
        protein: round(logged.reduce((s, m) => s + m.protein, 0) / logged.length, 1),
        carbs: round(logged.reduce((s, m) => s + m.carbs, 0) / logged.length, 1),
        fat: round(logged.reduce((s, m) => s + m.fat, 0) / logged.length, 1),
      }
    : null;

  const within = (key: MacroKey) =>
    targets
      ? logged.filter((m) => {
          const level = macroStatus(key, m[key], targets[key].value, 'limit').level;
          return level !== 'over';
        }).length
      : 0;

  const days = new Set(window.days);
  const weights = data.measurements
    .filter((m) => m.weightKg !== null && days.has(m.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  const weightFirst = weights[0]?.weightKg ?? null;
  const weightLast = weights[weights.length - 1]?.weightKg ?? null;

  const trainingDays = new Set<string>();
  let sets = 0;
  let volume = 0;
  for (const log of data.logs) {
    if (!days.has(log.date)) continue;
    for (const set of log.sets) {
      if (!isLoggedSet(set)) continue;
      trainingDays.add(log.date);
      sets += 1;
      volume += setVolume(set);
    }
  }

  return {
    totalDays: window.days.length,
    loggedDays: logged.length,
    average,
    withinCalories: within('calories'),
    withinCarbs: within('carbs'),
    withinFat: within('fat'),
    proteinMet: targets ? logged.filter((m) => m.protein >= targets.protein.value).length : 0,
    weightFirst,
    weightLast,
    weightChange: weights.length > 1 && weightFirst !== null && weightLast !== null ? round(weightLast - weightFirst, 1) : null,
    trainingDays: trainingDays.size,
    sets,
    volume: Math.round(volume),
  };
}

/** Change in percent, or null without a previous figure to compare with. */
export function percentChange(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
