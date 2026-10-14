/**
 * Water: how much to drink in a day, and how far along the day is.
 *
 * The target is the usual 35 ml per kilogram of body weight — a rule of thumb,
 * not a prescription, so it comes back with its working like every other
 * target and can be replaced by hand. It needs the weight alone: there is no
 * reason for water to wait for the age and height the calorie target needs.
 *
 * Water is a GOAL, like protein: there is an amount to reach and none to stop
 * at, so a day past its target simply reads "met".
 */
import { UserProfile } from '../models';
import { roundTo } from './targets';

/** Millilitres per kilogram of body weight. */
export const WATER_ML_PER_KG = 35;

/** What the quick buttons add: a glass and a small bottle, in ml. */
export const WATER_STEPS_ML: readonly number[] = [250, 500];

const valid = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export interface WaterTarget {
  /** Millilitres. */
  value: number;
  perKg: number;
  overridden: boolean;
}

/**
 * The day's water target in ml, or null with neither a weight nor an override.
 * The override is in LITRES, because that is how anyone says it.
 */
export function calculateWaterTarget(profile: Pick<UserProfile, 'weightKg' | 'waterOverride'> | null): WaterTarget | null {
  if (!profile) return null;
  if (valid(profile.waterOverride)) {
    return { value: Math.round(profile.waterOverride * 1000), perKg: WATER_ML_PER_KG, overridden: true };
  }
  if (!valid(profile.weightKg)) return null;
  return { value: roundTo(profile.weightKg * WATER_ML_PER_KG, 100), perKg: WATER_ML_PER_KG, overridden: false };
}

export type WaterLevel = 'none' | 'short' | 'met';

export interface WaterStatus {
  /** ml drunk. */
  consumed: number;
  target: number | null;
  /** ml still to drink; never negative. */
  remaining: number;
  /** consumed / target, 0 without a target. Not capped. */
  ratio: number;
  level: WaterLevel;
}

export function waterStatus(consumed: number, target: WaterTarget | null): WaterStatus {
  if (!target || target.value <= 0) return { consumed, target: null, remaining: 0, ratio: 0, level: 'none' };
  const ratio = consumed / target.value;
  return {
    consumed,
    target: target.value,
    remaining: Math.max(0, target.value - consumed),
    ratio,
    level: ratio >= 1 ? 'met' : 'short',
  };
}
