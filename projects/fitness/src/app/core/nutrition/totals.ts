/**
 * Adding meals up, and saying what the totals mean.
 *
 * A meal item's macros are never stored: they are its food's values scaled
 * by the quantity, computed here. So editing "200 g" to "150 g" cannot leave
 * a stale calorie figure behind.
 */
import { Macros, Meal, MealItem } from '../models';
import { DailyTargets } from './targets';

export const ZERO_MACROS: Readonly<Macros> = Object.freeze({ calories: 0, protein: 0, carbs: 0, fat: 0 });

export function addMacros(a: Macros, b: Macros): Macros {
  return {
    calories: a.calories + b.calories,
    protein: a.protein + b.protein,
    carbs: a.carbs + b.carbs,
    fat: a.fat + b.fat,
  };
}

export function scaleMacros(values: Macros, factor: number): Macros {
  const f = Number.isFinite(factor) && factor > 0 ? factor : 0;
  return {
    calories: values.calories * f,
    protein: values.protein * f,
    carbs: values.carbs * f,
    fat: values.fat * f,
  };
}

/** What `quantity` of an item contains. */
export function itemMacros(item: Pick<MealItem, 'values' | 'per' | 'quantity'>): Macros {
  return scaleMacros(item.values, item.per > 0 ? item.quantity / item.per : 0);
}

export function mealMacros(meal: Pick<Meal, 'items'>): Macros {
  return meal.items.reduce((sum, item) => addMacros(sum, itemMacros(item)), { ...ZERO_MACROS });
}

/** Totals of every meal on `date`. */
export function dayMacros(meals: readonly Meal[], date: string): Macros {
  return meals
    .filter((meal) => meal.date === date)
    .reduce((sum, meal) => addMacros(sum, mealMacros(meal)), { ...ZERO_MACROS });
}

/** Whole kcal, grams to one decimal — how every figure is shown. */
export function roundMacros(m: Macros): Macros {
  const g = (n: number) => Math.round(n * 10) / 10;
  return { calories: Math.round(m.calories), protein: g(m.protein), carbs: g(m.carbs), fat: g(m.fat) };
}

export type MacroKey = keyof Macros;

/**
 * - `short` / `met` — a goal (protein): not yet reached / reached.
 * - `ok` / `near` / `reached` / `over` — a limit: comfortably under / within
 *   10% of it / at it / past it.
 * - `none` — no target to measure against.
 */
export type MacroLevel = 'none' | 'short' | 'met' | 'ok' | 'near' | 'reached' | 'over';

export interface MacroStatus {
  key: MacroKey;
  consumed: number;
  target: number | null;
  /** How much is still allowed (a limit) or still needed (a goal); never negative. */
  remaining: number;
  /** How far past a limit; 0 otherwise. */
  over: number;
  /** consumed / target, 0 without a target. Not capped. */
  ratio: number;
  level: MacroLevel;
}

/** A limit counts as "near" from this share of it. */
export const NEAR_LIMIT = 0.9;
/** Within this share past a limit still reads as "reached", not "over". */
const REACHED_TOLERANCE = 0.02;

export function macroStatus(key: MacroKey, consumed: number, target: number | null, kind: 'goal' | 'limit'): MacroStatus {
  if (!target || target <= 0) {
    return { key, consumed, target: null, remaining: 0, over: 0, ratio: 0, level: 'none' };
  }
  const ratio = consumed / target;
  const remaining = Math.max(0, target - consumed);
  const over = Math.max(0, consumed - target);

  let level: MacroLevel;
  if (kind === 'goal') level = ratio >= 1 ? 'met' : 'short';
  else if (ratio < NEAR_LIMIT) level = 'ok';
  else if (ratio < 1) level = 'near';
  else level = ratio <= 1 + REACHED_TOLERANCE ? 'reached' : 'over';

  return { key, consumed, target, remaining, over, ratio, level };
}

/** Protein is the one to reach; the rest are the ones not to pass. */
export const MACRO_KIND: Readonly<Record<MacroKey, 'goal' | 'limit'>> = {
  calories: 'limit',
  protein: 'goal',
  carbs: 'limit',
  fat: 'limit',
};

export function dayStatuses(totals: Macros, targets: DailyTargets | null): Record<MacroKey, MacroStatus> {
  const target = (key: MacroKey) => (targets ? targets[key].value : null);
  return {
    calories: macroStatus('calories', totals.calories, target('calories'), MACRO_KIND.calories),
    protein: macroStatus('protein', totals.protein, target('protein'), MACRO_KIND.protein),
    carbs: macroStatus('carbs', totals.carbs, target('carbs'), MACRO_KIND.carbs),
    fat: macroStatus('fat', totals.fat, target('fat'), MACRO_KIND.fat),
  };
}

export type AlertSeverity = 'error' | 'warning' | 'info';

export interface DayAlert {
  key: MacroKey;
  level: MacroLevel;
  severity: AlertSeverity;
  /** The grams (or kcal) the message is about: over, left, or still needed. */
  amount: number;
}

const SEVERITY_ORDER: Record<AlertSeverity, number> = { error: 0, warning: 1, info: 2 };

/**
 * What the user should be told, most urgent first.
 *
 * A limit reached or passed is a stop sign; one nearly reached is a warning;
 * protein still missing is a reminder — but only once something has been
 * eaten, so an empty morning is not greeted with a list of shortfalls.
 */
export function dayAlerts(statuses: Record<MacroKey, MacroStatus>): DayAlert[] {
  const alerts: DayAlert[] = [];
  const anythingEaten = statuses.calories.consumed > 0;

  for (const status of Object.values(statuses)) {
    switch (status.level) {
      case 'over':
        alerts.push({ key: status.key, level: status.level, severity: 'error', amount: status.over });
        break;
      case 'reached':
        alerts.push({ key: status.key, level: status.level, severity: 'error', amount: 0 });
        break;
      case 'near':
        alerts.push({ key: status.key, level: status.level, severity: 'warning', amount: status.remaining });
        break;
      case 'short':
        if (anythingEaten) {
          alerts.push({ key: status.key, level: status.level, severity: 'info', amount: status.remaining });
        }
        break;
    }
  }
  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
