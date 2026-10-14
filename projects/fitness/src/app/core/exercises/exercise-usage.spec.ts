import { describe, expect, it } from 'vitest';

import { Exercise, ExerciseLog, PlannedExercise } from '../models';
import { byUsage, exerciseUsage } from './exercise-usage';

const exercise = (id: string) => ({ id, name: id }) as Exercise;
const log = (exerciseId: string, date: string) => ({ exerciseId, date }) as ExerciseLog;
const planned = (exerciseId: string) => ({ exerciseId }) as PlannedExercise;

describe('exercise usage', () => {
  it('counts logs and places in the plan, and remembers the last day', () => {
    const usage = exerciseUsage(
      [log('bench', '2026-09-20'), log('bench', '2026-09-27'), log('squat', '2026-09-22')],
      [planned('bench'), planned('curl')],
    );
    expect(usage.get('bench')).toEqual({ count: 3, last: '2026-09-27' });
    expect(usage.get('squat')).toEqual({ count: 1, last: '2026-09-22' });
    expect(usage.get('curl')).toEqual({ count: 1, last: '' });
    expect(usage.has('fly')).toBe(false);
  });

  it('puts the most used first, the most recent between equals, and keeps the rest in order', () => {
    const list = ['fly', 'curl', 'squat', 'dip', 'bench', 'row'].map(exercise);
    const usage = exerciseUsage(
      [log('bench', '2026-09-20'), log('bench', '2026-09-21'), log('squat', '2026-09-10'), log('row', '2026-09-25')],
      [],
    );
    expect(byUsage(list, usage).map((e) => e.id)).toEqual(['bench', 'row', 'squat', 'fly', 'curl', 'dip']);
  });

  it('leaves the list as it was when nothing is used', () => {
    const list = ['c', 'a', 'b'].map(exercise);
    expect(byUsage(list, new Map()).map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });
});
