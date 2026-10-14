/**
 * Everything the app stores, as plain interfaces.
 *
 * Every record has a stable `id`. Meals carry `date`, a LOCAL calendar key
 * (`2026-09-27`, see `dates.ts`): a meal eaten at 00:30 belongs to the day the
 * user says it does, and a UTC timestamp would file it under yesterday for
 * half the planet.
 */

/** A bilingual name, rendered with `| localized`. */
export interface LocalizedName {
  ar: string;
  en: string;
}

export type Gender = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'veryActive';
export type Goal = 'lose' | 'maintain' | 'gain' | 'muscle';

export interface UserProfile {
  name: string;
  weightKg: number | null;
  heightCm: number | null;
  age: number | null;
  gender: Gender;
  activity: ActivityLevel;
  goal: Goal;
  /** Each, when set, replaces the calculated target of the same name. */
  calorieOverride: number | null;
  proteinOverride: number | null;
  carbsOverride: number | null;
  fatOverride: number | null;
  /**
   * The day's water in LITRES, replacing the one worked out from the weight.
   * Optional: a profile saved before water was tracked has none, and reads as
   * "calculate it".
   */
  waterOverride?: number | null;
  updatedAt: string;
}

/** Calories in kcal, the three macros in grams. */
export interface Macros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export type FoodUnit = 'g' | 'ml' | 'piece' | 'loaf' | 'slice' | 'tbsp' | 'scoop';

/**
 * A food and what it contains.
 *
 * `values` are per `per` units — per 100 g of chicken, per 1 egg — because
 * that is how a label or a table reads, and "1.65 kcal per gram" is not.
 */
export interface Food {
  id: string;
  name: LocalizedName;
  unit: FoodUnit;
  per: number;
  values: Macros;
  /** Added by the user; built-in foods are read-only. */
  custom?: boolean;
  createdAt?: string;
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

/**
 * One line of a meal.
 *
 * The food's name, unit and values are COPIED in rather than looked up, so a
 * meal logged last month still adds up the same after the food list is edited
 * — and a line typed by hand (no `foodId`) is just a food with one unit.
 */
export interface MealItem {
  id: string;
  foodId: string | null;
  name: LocalizedName;
  unit: FoodUnit;
  per: number;
  values: Macros;
  quantity: number;
}

export interface Meal {
  id: string;
  date: string;
  type: MealType;
  items: MealItem[];
  note: string;
  createdAt: string;
  updatedAt: string;
}

/** One set: kilograms × repetitions. Weight is optional — a push-up has none. */
export interface WorkoutSet {
  weight: number | null;
  reps: number | null;
  /**
   * Reps in reserve: how many more the set had left in it — 0 is to failure.
   * On a log it is how the set went; on the plan, the effort to aim for.
   * Optional, and absent on sets written before it was asked.
   */
  rir?: number | null;
}

/**
 * An exercise done on a day, with its sets.
 *
 * The name, target, equipment and picture are copied from the library when
 * it is added, so the day renders without loading the 8.7 MB exercise file.
 */
export interface ExerciseLog {
  id: string;
  date: string;
  exerciseId: string;
  name: string;
  target: string;
  equipment: string;
  /**
   * The dataset's picture path (`images/0025-ztAa1RK.jpg` — it carries a hash,
   * so it cannot be derived from the id). Absent on logs written before it was
   * copied, and on plan logs; the day fills those in once from the library.
   */
  image?: string;
  sets: WorkoutSet[];
  /** The weekly-plan entry this was logged from with "done" — absent for an exercise added by hand. */
  planId?: string;
  createdAt: string;
  updatedAt: string;
}

/** A day of the week as `Date.getDay()` counts it: 0 is Sunday, 6 is Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * One exercise in the weekly plan: what to do on a weekday, set by set.
 *
 * The sets are the PRESCRIPTION — weight × reps each, exactly as they are to
 * be logged — so "done" writes them into the day's log unchanged, and the log
 * is then where a set that went differently is corrected. The name, target
 * and equipment are copied from the library, as on a log.
 */
export interface PlannedExercise {
  id: string;
  weekday: Weekday;
  /** Position within its day; lower first. */
  order: number;
  exerciseId: string;
  name: string;
  target: string;
  equipment: string;
  sets: WorkoutSet[];
  createdAt: string;
  updatedAt: string;
}

/** A day's body measurements. At most one per day; every figure optional. */
export interface Measurement {
  id: string;
  date: string;
  weightKg: number | null;
  bodyFatPct: number | null;
  waistCm: number | null;
  chestCm: number | null;
  armCm: number | null;
  hipsCm: number | null;
  thighCm: number | null;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export type MeasurementField = 'weightKg' | 'bodyFatPct' | 'waistCm' | 'chestCm' | 'armCm' | 'hipsCm' | 'thighCm';

/**
 * What a day adds up to beyond meals and sets: the water drunk and the walk.
 * At most one per day, and a day with nothing in it is not stored.
 */
export interface DayLog {
  id: string;
  date: string;
  /** Millilitres. */
  waterMl: number;
  /** The day's walking — the distance, the time, or both. */
  walkKm: number | null;
  walkMinutes: number | null;
  createdAt: string;
  updatedAt: string;
}

/** An exercise exactly as the dataset ships it — deliberately not renamed. */
export interface Exercise {
  id: string;
  name: string;
  category: string;
  body_part: string;
  equipment: string;
  instructions: Record<string, string>;
  instruction_steps: Record<string, string[]>;
  muscle_group: string;
  secondary_muscles: string[];
  target: string;
  image: string;
  gif_url: string;
  created_at?: string;
}
