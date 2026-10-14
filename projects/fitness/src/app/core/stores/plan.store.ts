/** The weekly workout plan: what to do on each weekday, set by set. */
import { Injectable, inject } from '@angular/core';

import { Collection, newId, nowIso } from '../local-db';
import { Exercise, PlannedExercise, Weekday, WorkoutSet } from '../models';
import { copySets, planForDay } from '../training/plan';
import { SharedExercise } from '../training/plan-share';
import { isLoggedSet, previousLog } from '../training/training';
import { ExerciseLogStore } from './exercise-log.store';

/** A new plan entry with no history to copy: three sets, the most common prescription. */
const DEFAULT_SETS = 3;

@Injectable({ providedIn: 'root' })
export class PlanStore {
  private readonly plan = new Collection<PlannedExercise>('plan');
  private readonly logs = inject(ExerciseLogStore);

  readonly all = this.plan.rows;

  byId(id: string): PlannedExercise | undefined {
    return this.plan.byId(id);
  }

  forDay(weekday: Weekday): PlannedExercise[] {
    return planForDay(this.all(), weekday);
  }

  /**
   * Adds an exercise to a weekday, prescribed as it was last done — the
   * usual workout is planned by adjusting numbers, not typing them.
   */
  add(weekday: Weekday, exercise: Pick<Exercise, 'id' | 'name' | 'target' | 'equipment'>): PlannedExercise {
    const now = nowIso();
    const day = this.forDay(weekday);
    const last = previousLog(this.logs.all(), { id: '', exerciseId: exercise.id, date: '9999-12-31', createdAt: now });
    const sets = last?.sets.filter(isLoggedSet);
    return this.plan.insert({
      id: newId(),
      weekday,
      order: day.length ? day[day.length - 1].order + 1 : 0,
      exerciseId: exercise.id,
      name: exercise.name,
      target: exercise.target,
      equipment: exercise.equipment,
      sets: sets?.length ? copySets(sets) : Array.from({ length: DEFAULT_SETS }, () => ({ weight: null, reps: null })),
      createdAt: now,
      updatedAt: now,
    });
  }

  setSets(id: string, sets: WorkoutSet[]): void {
    this.plan.update(id, { sets, updatedAt: nowIso() });
  }

  /** One place up (-1) or down (+1) within its day. */
  move(id: string, direction: -1 | 1): void {
    const item = this.byId(id);
    if (!item) return;
    const day = this.forDay(item.weekday);
    const from = day.findIndex((entry) => entry.id === id);
    const to = from + direction;
    if (to < 0 || to >= day.length) return;
    [day[from], day[to]] = [day[to], day[from]];
    // Renumbered from 0: orders stay dense however many moves came before.
    const now = nowIso();
    day.forEach((entry, order) => {
      if (entry.order !== order) this.plan.update(entry.id, { order, updatedAt: now });
    });
  }

  remove(id: string): void {
    this.plan.remove(id);
  }

  /**
   * Replaces the whole plan with one from elsewhere — a link someone shared.
   * Each exercise gets a new id here and keeps its place within its day.
   * Returns how many exercises the plan now has.
   */
  replaceWith(shared: readonly SharedExercise[]): number {
    const now = nowIso();
    const nextOrder = new Map<Weekday, number>();
    this.plan.replaceAll(
      shared.map(({ weekday, exerciseId, name, target, equipment, sets }) => {
        const order = nextOrder.get(weekday) ?? 0;
        nextOrder.set(weekday, order + 1);
        return { id: newId(), weekday, order, exerciseId, name, target, equipment, sets: copySets(sets), createdAt: now, updatedAt: now };
      }),
    );
    return shared.length;
  }

  /** Makes one weekday a copy of another — push day on Saturday and again on Tuesday. What `to` held is replaced. */
  copyDay(from: Weekday, to: Weekday): number {
    if (from === to) return 0;
    const source = this.forDay(from);
    this.plan.removeWhere((entry) => entry.weekday === to);
    const now = nowIso();
    source.forEach((entry, order) =>
      this.plan.insert({ ...entry, id: newId(), weekday: to, order, sets: copySets(entry.sets), createdAt: now, updatedAt: now }),
    );
    return source.length;
  }
}
