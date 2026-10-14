/**
 * Daily targets from the profile.
 *
 * Transparent on purpose: every target comes back WITH the numbers that made
 * it, so the profile screen can show the working ("BMR 1,780 × 1.55 + 250")
 * rather than a figure to take on trust. These are the standard textbook
 * formulas, not advice, and every target can be overridden.
 *
 * Protein is a GOAL (reach at least this much); calories, carbs and fat are
 * LIMITS (stop once reached). Carbs get whatever calories protein and fat
 * leave, so the four always add up.
 */
import { ActivityLevel, Goal, UserProfile } from '../models';

/** Multipliers on BMR — the same five the previous version of this app used. */
export const ACTIVITY_FACTORS: Readonly<Record<ActivityLevel, number>> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  veryActive: 1.9,
};

/** kcal added to (or taken from) maintenance for each goal. */
export const GOAL_ADJUSTMENTS: Readonly<Record<Goal, number>> = {
  lose: -500,
  maintain: 0,
  gain: 300,
  muscle: 250,
};

/** Grams of protein per kg of body weight for each goal. */
export const PROTEIN_PER_KG: Readonly<Record<Goal, number>> = {
  lose: 1.8,
  maintain: 1.4,
  gain: 1.6,
  muscle: 2,
};

/** Share of the day's calories given to fat. */
export const FAT_SHARE = 0.25;

/** The calorie target never goes below this, whatever the arithmetic says. */
export const MIN_DAILY_CALORIES = 1200;

/** kcal per gram. */
export const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 } as const;

const valid = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0;

export const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/** Body-mass index to one decimal, or null without a usable weight and height. */
export function calculateBMI(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
  if (!valid(weightKg) || !valid(heightCm)) return null;
  const metres = heightCm / 100;
  return Math.round((weightKg / (metres * metres)) * 10) / 10;
}

/** Basal metabolic rate, Mifflin–St Jeor, in whole kcal. */
export function calculateBMR(p: Pick<UserProfile, 'weightKg' | 'heightCm' | 'age' | 'gender'>): number | null {
  if (!valid(p.weightKg) || !valid(p.heightCm) || !valid(p.age)) return null;
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  return Math.round(base + (p.gender === 'male' ? 5 : -161));
}

export interface CalorieTarget {
  value: number;
  bmr: number;
  activityFactor: number;
  /** BMR × activity: what keeps the weight where it is. */
  maintenance: number;
  adjustment: number;
  /** True when the arithmetic was lifted to MIN_DAILY_CALORIES. */
  floored: boolean;
  overridden: boolean;
}

export interface MacroTarget {
  /** Grams. */
  value: number;
  overridden: boolean;
}

export interface DailyTargets {
  calories: CalorieTarget;
  protein: MacroTarget & { perKg: number };
  fat: MacroTarget & { share: number };
  carbs: MacroTarget;
}

/**
 * All four targets, or null until the profile has weight, height and age —
 * without them there is nothing honest to calculate.
 */
export function calculateTargets(profile: UserProfile | null): DailyTargets | null {
  if (!profile) return null;
  const bmr = calculateBMR(profile);
  if (bmr === null || !valid(profile.weightKg)) return null;

  const activityFactor = ACTIVITY_FACTORS[profile.activity];
  const maintenance = roundTo(bmr * activityFactor, 10);
  const adjustment = GOAL_ADJUSTMENTS[profile.goal];
  const raw = roundTo(maintenance + adjustment, 10);
  const calculatedCalories = Math.max(raw, MIN_DAILY_CALORIES);

  const calories = valid(profile.calorieOverride) ? Math.round(profile.calorieOverride) : calculatedCalories;

  const perKg = PROTEIN_PER_KG[profile.goal];
  const protein = valid(profile.proteinOverride)
    ? Math.round(profile.proteinOverride)
    : Math.round(profile.weightKg * perKg);

  const fat = valid(profile.fatOverride)
    ? Math.round(profile.fatOverride)
    : Math.round((calories * FAT_SHARE) / KCAL_PER_G.fat);

  // Whatever protein and fat leave — never negative, even on an odd override.
  const leftForCarbs = calories - protein * KCAL_PER_G.protein - fat * KCAL_PER_G.fat;
  const carbs = valid(profile.carbsOverride)
    ? Math.round(profile.carbsOverride)
    : Math.max(0, Math.round(leftForCarbs / KCAL_PER_G.carbs));

  return {
    calories: {
      value: calories,
      bmr,
      activityFactor,
      maintenance,
      adjustment,
      floored: raw < MIN_DAILY_CALORIES,
      overridden: valid(profile.calorieOverride),
    },
    protein: { value: protein, perKg, overridden: valid(profile.proteinOverride) },
    fat: { value: fat, share: FAT_SHARE, overridden: valid(profile.fatOverride) },
    carbs: { value: carbs, overridden: valid(profile.carbsOverride) },
  };
}
