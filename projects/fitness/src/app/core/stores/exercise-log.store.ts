/** The exercises done each day, with their sets. */
import { Injectable } from '@angular/core';

import { Collection, newId, nowIso } from '../local-db';
import { Exercise, ExerciseLog, PlannedExercise, WorkoutSet } from '../models';
import { copySets } from '../training/plan';
import { isLoggedSet, previousLog, summarizeDay } from '../training/training';

@Injectable({ providedIn: 'root' })
export class ExerciseLogStore {
  private readonly logs = new Collection<ExerciseLog>('exerciseLogs');

  readonly all = this.logs.rows;

  byId(id: string): ExerciseLog | undefined {
    return this.logs.byId(id);
  }

  /** A day's exercises in the order they were done. */
  forDay(date: string): ExerciseLog[] {
    return this.all()
      .filter((log) => log.date === date)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  summaryFor(date: string) {
    return summarizeDay(this.forDay(date));
  }

  lastTime(log: ExerciseLog): ExerciseLog | undefined {
    return previousLog(this.all(), log);
  }

  /**
   * Adds an exercise to a day, its sets pre-filled with last time's — so the
   * usual workout is logged by adjusting numbers, not typing them.
   */
  add(date: string, exercise: Pick<Exercise, 'id' | 'name' | 'target' | 'equipment'> & { image?: string }): ExerciseLog {
    const now = nowIso();
    const draft: ExerciseLog = {
      id: newId(),
      date,
      exerciseId: exercise.id,
      name: exercise.name,
      ...(exercise.image ? { image: exercise.image } : {}),
      target: exercise.target,
      equipment: exercise.equipment,
      sets: [],
      createdAt: now,
      updatedAt: now,
    };
    const last = previousLog(this.all(), draft);
    draft.sets = last ? copySets(last.sets.filter(isLoggedSet)) : [{ weight: null, reps: null }];
    return this.logs.insert(draft);
  }

  /**
   * "Done" on a planned exercise: logs it on the day with EXACTLY the planned
   * sets — the weights and reps the plan prescribes, not last time's — and
   * remembers which plan entry it came from, so the plan shows it done. A set
   * that went differently is then corrected in the log like any other.
   *
   * `at` orders a batch: a day lists its logs by `createdAt`, and "done all"
   * writing five in the same millisecond would list them in any order.
   */
  logPlanned(date: string, planned: PlannedExercise, at: Date = new Date()): ExerciseLog {
    const now = at.toISOString();
    return this.logs.insert({
      id: newId(),
      date,
      exerciseId: planned.exerciseId,
      name: planned.name,
      target: planned.target,
      equipment: planned.equipment,
      sets: copySets(planned.sets),
      planId: planned.id,
      createdAt: now,
      updatedAt: now,
    });
  }

  setSets(id: string, sets: WorkoutSet[]): void {
    this.logs.update(id, { sets, updatedAt: nowIso() });
  }

  /** Fills in the picture of a log written without one. Not an edit, so `updatedAt` stays. */
  setImage(id: string, image: string): void {
    this.logs.update(id, { image });
  }

  remove(id: string): void {
    this.logs.remove(id);
  }
}
