import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import '../locale';
import { ExerciseLog, PlannedExercise } from '../models';
import { ExerciseLogStore } from '../stores/exercise-log.store';
import { PlanStore } from '../stores/plan.store';
import { isComplete, matchPlan, weekdayOf, weekOrder } from './plan';

/** Round trips through localStorage, as closing and reopening the app does. */
function fresh() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  return { plan: TestBed.inject(PlanStore), logs: TestBed.inject(ExerciseLogStore) };
}

const bench = { id: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell' };
const squat = { id: '0043', name: 'barbell full squat', target: 'glutes', equipment: 'barbell' };

const entry = (id: string, exerciseId: string): PlannedExercise => ({
  id,
  weekday: 6,
  order: 0,
  exerciseId,
  name: exerciseId,
  target: '',
  equipment: '',
  sets: [{ weight: 60, reps: 10 }],
  createdAt: '',
  updatedAt: '',
});

const log = (id: string, exerciseId: string, planId?: string): ExerciseLog => ({
  id,
  date: '2026-09-26',
  exerciseId,
  name: exerciseId,
  target: '',
  equipment: '',
  sets: [],
  planId,
  createdAt: '',
  updatedAt: '',
});

beforeEach(() => localStorage.clear());

describe('the week', () => {
  it('starts on Saturday in Arabic and on Sunday in English', () => {
    expect(weekOrder('ar')).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(weekOrder('en')).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('knows the weekday of a date', () => {
    expect(weekdayOf('2026-09-26')).toBe(6); // a Saturday
    expect(weekdayOf('2026-09-27')).toBe(0);
  });
});

describe('matching the plan to the day', () => {
  it('prefers the log written by "done", then one added by hand', () => {
    const items = [entry('p1', 'bench'), entry('p2', 'squat')];
    const matched = matchPlan(items, [log('l1', 'squat'), log('l2', 'bench', 'p1')]);
    expect(matched.get('p1')?.id).toBe('l2');
    expect(matched.get('p2')?.id).toBe('l1');
  });

  it('answers each entry with its own log', () => {
    // Bench planned twice, logged once by hand: only one is done.
    const matched = matchPlan([entry('p1', 'bench'), entry('p2', 'bench')], [log('l1', 'bench')]);
    expect(matched.size).toBe(1);
  });

  it('ignores a log that belongs to another entry', () => {
    const matched = matchPlan([entry('p1', 'bench')], [log('l1', 'bench', 'someone-else')]);
    expect(matched.size).toBe(0);
  });

  it('is ready to log only when every set has its reps', () => {
    expect(isComplete({ sets: [{ weight: null, reps: 12 }] })).toBe(true);
    expect(isComplete({ sets: [{ weight: 60, reps: 10 }, { weight: 60, reps: null }] })).toBe(false);
    expect(isComplete({ sets: [] })).toBe(false);
  });
});

describe('the plan store', () => {
  it('plans a new exercise as three empty sets, or as it was last done', () => {
    const { plan, logs } = fresh();
    expect(plan.add(6, bench).sets).toEqual([
      { weight: null, reps: null },
      { weight: null, reps: null },
      { weight: null, reps: null },
    ]);
    const done = logs.add('2026-09-20', squat);
    logs.setSets(done.id, [{ weight: 80, reps: 10 }, { weight: 90, reps: 8 }]);
    expect(plan.add(6, squat).sets).toEqual([{ weight: 80, reps: 10 }, { weight: 90, reps: 8 }]);
  });

  it('keeps each day in its own order, and moves within it', () => {
    const { plan } = fresh();
    const a = plan.add(6, bench);
    const b = plan.add(6, squat);
    plan.add(1, bench);
    expect(plan.forDay(6).map((e) => e.id)).toEqual([a.id, b.id]);
    plan.move(b.id, -1);
    expect(fresh().plan.forDay(6).map((e) => e.id)).toEqual([b.id, a.id]);
    // Past the top is a no-op.
    plan.move(b.id, -1);
    expect(plan.forDay(6)[0].id).toBe(b.id);
  });

  it('copies a day over another, replacing what it held', () => {
    const { plan } = fresh();
    const a = plan.add(6, bench);
    plan.setSets(a.id, [{ weight: 60, reps: 10 }]);
    plan.add(2, squat);
    expect(plan.copyDay(6, 2)).toBe(1);
    const copied = plan.forDay(2);
    expect(copied.map((e) => e.exerciseId)).toEqual(['0025']);
    expect(copied[0].sets).toEqual([{ weight: 60, reps: 10 }]);
    expect(copied[0].id).not.toBe(a.id);
  });
});

describe('"done"', () => {
  it('logs exactly the planned sets, linked to the plan entry', () => {
    const { plan, logs } = fresh();
    const planned = plan.add(6, bench);
    plan.setSets(planned.id, [{ weight: 60, reps: 12 }, { weight: 70, reps: 10 }, { weight: null, reps: 15 }]);

    const logged = logs.logPlanned('2026-09-26', plan.byId(planned.id)!);
    expect(logged).toMatchObject({ date: '2026-09-26', exerciseId: '0025', planId: planned.id });
    expect(logged.sets).toEqual([{ weight: 60, reps: 12 }, { weight: 70, reps: 10 }, { weight: null, reps: 15 }]);

    // Correcting the log leaves the plan as it was.
    logs.setSets(logged.id, [{ weight: 60, reps: 11 }]);
    expect(fresh().plan.byId(planned.id)!.sets[0]).toEqual({ weight: 60, reps: 12 });
  });

  it('orders a batch as it was given', () => {
    const { plan, logs } = fresh();
    const a = plan.add(6, bench);
    const b = plan.add(6, squat);
    const start = Date.now();
    [a, b].forEach((item, i) => logs.logPlanned('2026-09-26', item, new Date(start + i)));
    expect(logs.forDay('2026-09-26').map((l) => l.planId)).toEqual([a.id, b.id]);
  });
});
