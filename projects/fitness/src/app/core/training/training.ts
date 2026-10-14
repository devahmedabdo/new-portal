/** Workout arithmetic — pure, so it is tested without a browser. */
import { ExerciseLog, WorkoutSet } from '../models';

/** A set counts once it has repetitions; an empty row is a plan, not work. */
export const isLoggedSet = (set: WorkoutSet): boolean => (set.reps ?? 0) > 0;

/** Kilograms moved: weight × reps. A body-weight set moves no counted weight. */
export const setVolume = (set: WorkoutSet): number => (set.weight ?? 0) * (set.reps ?? 0);

export interface DayTraining {
  exercises: number;
  sets: number;
  /** kg. */
  volume: number;
}

export function summarizeDay(logs: readonly ExerciseLog[]): DayTraining {
  let sets = 0;
  let volume = 0;
  for (const log of logs) {
    for (const set of log.sets) {
      if (!isLoggedSet(set)) continue;
      sets += 1;
      volume += setVolume(set);
    }
  }
  return { exercises: logs.length, sets, volume: Math.round(volume) };
}

/**
 * The most recent earlier log of the same exercise — "last time", which is
 * what the next set is chosen against.
 *
 * Earlier means an earlier day, or earlier the same day; the log being
 * filled in is never its own last time.
 */
export function previousLog(logs: readonly ExerciseLog[], current: Pick<ExerciseLog, 'id' | 'exerciseId' | 'date' | 'createdAt'>): ExerciseLog | undefined {
  return logs
    .filter(
      (log) =>
        log.exerciseId === current.exerciseId &&
        log.id !== current.id &&
        (log.date < current.date || (log.date === current.date && log.createdAt < current.createdAt)) &&
        log.sets.some(isLoggedSet),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0];
}

/** A set's reps in reserve, or null when it has none. */
export const setRir = (set: WorkoutSet): number | null => (typeof set.rir === 'number' && set.rir >= 0 ? set.rir : null);

/** "60×12 · 70×10 RIR 1 · 12" — sets as they are said out loud, with the reps in reserve where there are any. */
export function describeSets(sets: readonly WorkoutSet[]): string {
  return sets
    .filter(isLoggedSet)
    .map((set) => {
      const rir = setRir(set);
      return (set.weight ? `${set.weight}×${set.reps}` : `${set.reps}`) + (rir === null ? '' : ` RIR ${rir}`);
    })
    .join(' · ');
}

/** Average walking speed in km/h to one decimal — or null unless both the distance and the time are known. */
export function walkingSpeed(km: number | null | undefined, minutes: number | null | undefined): number | null {
  if (!km || !minutes || km < 0 || minutes < 0) return null;
  return Math.round(((km * 60) / minutes) * 10) / 10;
}

/** How one exercise has gone, one point per day it was done — what its card's chart draws. */
export interface ExerciseProgress {
  /**
   * `weight`: the heaviest weight lifted each day, in kg, once any set carried
   * one. `reps`: the most repetitions in one set, for a body-weight exercise,
   * where there is no weight to follow.
   */
  measure: 'weight' | 'reps';
  /** Oldest first. */
  dates: string[];
  /** One per date. `null` is a day with no weighted set in a weighted exercise — a gap, not a zero. */
  values: (number | null)[];
}

/** Days shown: past this a phone-width chart is a smear, and the point is the recent trend. */
export const PROGRESS_SESSIONS = 12;

/**
 * An exercise's progress up to and including `upTo`, so a past day's card
 * shows where things stood THEN rather than what came after. Two logs of it on
 * one day are one point; a log with no finished set is not a session.
 */
export function exerciseProgress(
  logs: readonly ExerciseLog[],
  exerciseId: string,
  upTo: string,
  limit: number = PROGRESS_SESSIONS,
): ExerciseProgress {
  const byDay = new Map<string, WorkoutSet[]>();
  for (const log of logs) {
    if (log.exerciseId !== exerciseId || log.date > upTo) continue;
    const sets = log.sets.filter(isLoggedSet);
    if (sets.length) byDay.set(log.date, [...(byDay.get(log.date) ?? []), ...sets]);
  }

  const dates = [...byDay.keys()].sort().slice(-limit);
  const weighted = dates.some((date) => byDay.get(date)!.some((set) => (set.weight ?? 0) > 0));
  const values = dates.map((date) => {
    const sets = byDay.get(date)!;
    if (!weighted) return Math.max(...sets.map((set) => set.reps ?? 0));
    const weights = sets.map((set) => set.weight ?? 0).filter((weight) => weight > 0);
    return weights.length ? Math.max(...weights) : null;
  });

  return { measure: weighted ? 'weight' : 'reps', dates, values };
}
