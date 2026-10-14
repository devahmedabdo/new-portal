/** How often each exercise is used — what puts the usual ones first in the picker. Pure, so it is tested without storage. */
import { Exercise, ExerciseLog, PlannedExercise } from '../models';

export interface ExerciseUsage {
  /** Times logged, plus places in the weekly plan. */
  count: number;
  /** The latest day it was logged — '' if only planned. */
  last: string;
}

/**
 * Usage per exercise id.
 *
 * A place in the weekly plan counts like a log: someone building a new plan
 * has logged nothing yet, and the exercises already planned for Saturday are
 * the likeliest picks for Tuesday.
 */
export function exerciseUsage(logs: readonly ExerciseLog[], plan: readonly PlannedExercise[]): Map<string, ExerciseUsage> {
  const usage = new Map<string, ExerciseUsage>();
  const bump = (id: string, date: string) => {
    const current = usage.get(id) ?? { count: 0, last: '' };
    usage.set(id, { count: current.count + 1, last: date > current.last ? date : current.last });
  };
  for (const log of logs) bump(log.exerciseId, log.date);
  for (const entry of plan) bump(entry.exerciseId, '');
  return usage;
}

/**
 * The most used first — then, between equals, the most recently logged —
 * and every exercise never used after them in the order it came in.
 *
 * The sort is stable, so a search or a body-part filter keeps its own order
 * inside each group.
 */
export function byUsage(exercises: readonly Exercise[], usage: ReadonlyMap<string, ExerciseUsage>): Exercise[] {
  return [...exercises].sort((a, b) => {
    const ua = usage.get(a.id);
    const ub = usage.get(b.id);
    return (ub?.count ?? 0) - (ua?.count ?? 0) || (ub?.last ?? '').localeCompare(ua?.last ?? '');
  });
}
