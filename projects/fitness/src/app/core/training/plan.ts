/**
 * The weekly plan's rules, pure so they are tested without storage.
 */
import { getLocaleFirstDayOfWeek } from '@angular/common';

import { parseDateKey } from '../dates';
import { ExerciseLog, PlannedExercise, Weekday, WorkoutSet } from '../models';

export const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/**
 * The week in the order the language starts it — Saturday first in Arabic,
 * Sunday in English — from Angular's locale data rather than a guess.
 */
export function weekOrder(locale: string): Weekday[] {
  let first = 0;
  try {
    first = getLocaleFirstDayOfWeek(locale);
  } catch {
    // Locale data not registered: Sunday, as Date counts.
  }
  return WEEKDAYS.map((_, i) => ((first + i) % 7) as Weekday);
}

export const weekdayOf = (dateKey: string): Weekday => parseDateKey(dateKey).getDay() as Weekday;

/** A day's plan in its own order. */
export function planForDay(plan: readonly PlannedExercise[], weekday: Weekday): PlannedExercise[] {
  return plan.filter((item) => item.weekday === weekday).sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

/** Copies, so a later edit to the log never reaches back into the plan. The reps in reserve go along only when set. */
export const copySets = (sets: readonly WorkoutSet[]): WorkoutSet[] =>
  sets.map((set) => ({ weight: set.weight, reps: set.reps, ...(typeof set.rir === 'number' ? { rir: set.rir } : {}) }));

/**
 * Which of a day's logs each planned exercise is done by.
 *
 * First the logs written by "done" (they carry the plan entry's id), then an
 * exercise the user added by hand: logging the planned bench press from the
 * picker still ticks it off, so "done" is not offered a second time and the
 * day does not end up with two bench presses. Each log answers one entry.
 */
export function matchPlan(items: readonly PlannedExercise[], logs: readonly ExerciseLog[]): Map<string, ExerciseLog> {
  const matched = new Map<string, ExerciseLog>();
  const used = new Set<string>();
  for (const item of items) {
    const log = logs.find((l) => l.planId === item.id);
    if (log) {
      matched.set(item.id, log);
      used.add(log.id);
    }
  }
  for (const item of items) {
    if (matched.has(item.id)) continue;
    const log = logs.find((l) => !used.has(l.id) && !l.planId && l.exerciseId === item.exerciseId);
    if (log) {
      matched.set(item.id, log);
      used.add(log.id);
    }
  }
  return matched;
}

/** A plan entry is ready to log once every set has its reps; the weight may be blank (body weight). */
export const isComplete = (item: Pick<PlannedExercise, 'sets'>): boolean =>
  item.sets.length > 0 && item.sets.every((set) => (set.reps ?? 0) > 0);
