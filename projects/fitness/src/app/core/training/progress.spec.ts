import { describe, expect, it } from 'vitest';

import { ExerciseLog, WorkoutSet } from '../models';
import { exerciseProgress } from './training';

/**
 * The series each exercise card draws. What it must get right is what counts
 * as a session and which number stands for it — a warm-up set that happened
 * to be the only weighted one, or a plan row never finished, would put a
 * point on the chart that the user never lifted.
 */

let seq = 0;
const log = (date: string, sets: WorkoutSet[], exerciseId = '0025'): ExerciseLog => ({
  id: `log-${++seq}`,
  date,
  exerciseId,
  name: 'barbell bench press',
  target: 'pectorals',
  equipment: 'barbell',
  sets,
  createdAt: `${date}T10:00:00.000Z`,
  updatedAt: '',
});

describe('exercise progress', () => {
  it('is the heaviest weight of each day, oldest first', () => {
    const logs = [
      log('2026-09-20', [{ weight: 60, reps: 10 }, { weight: 65, reps: 8 }]),
      log('2026-09-13', [{ weight: 55, reps: 10 }]),
      log('2026-09-27', [{ weight: 70, reps: 6 }, { weight: 60, reps: 10 }]),
    ];
    expect(exerciseProgress(logs, '0025', '2026-09-27')).toEqual({
      measure: 'weight',
      dates: ['2026-09-13', '2026-09-20', '2026-09-27'],
      values: [55, 65, 70],
    });
  });

  it('stops at the day on screen, so a past day shows where things stood then', () => {
    const logs = [log('2026-09-13', [{ weight: 55, reps: 10 }]), log('2026-09-27', [{ weight: 70, reps: 6 }])];
    expect(exerciseProgress(logs, '0025', '2026-09-20').dates).toEqual(['2026-09-13']);
  });

  it('counts only this exercise, and only sets that were done', () => {
    const logs = [
      log('2026-09-20', [{ weight: 100, reps: 5 }], '0043'),
      // Planned but never done: reps empty.
      log('2026-09-22', [{ weight: 80, reps: null }]),
      log('2026-09-24', [{ weight: 62.5, reps: 8 }]),
    ];
    expect(exerciseProgress(logs, '0025', '2026-09-27')).toMatchObject({ dates: ['2026-09-24'], values: [62.5] });
  });

  it('makes two logs on one day one point', () => {
    const logs = [log('2026-09-27', [{ weight: 60, reps: 10 }]), log('2026-09-27', [{ weight: 72.5, reps: 4 }])];
    expect(exerciseProgress(logs, '0025', '2026-09-27')).toMatchObject({ dates: ['2026-09-27'], values: [72.5] });
  });

  it('follows the reps of a body-weight exercise', () => {
    const logs = [
      log('2026-09-20', [{ weight: null, reps: 12 }, { weight: null, reps: 15 }]),
      log('2026-09-27', [{ weight: null, reps: 18 }]),
    ];
    expect(exerciseProgress(logs, '0025', '2026-09-27')).toEqual({
      measure: 'reps',
      dates: ['2026-09-20', '2026-09-27'],
      values: [15, 18],
    });
  });

  it('leaves a gap, not a zero, for a body-weight day in a weighted exercise', () => {
    const logs = [
      log('2026-09-20', [{ weight: 60, reps: 10 }]),
      log('2026-09-24', [{ weight: null, reps: 20 }]),
      log('2026-09-27', [{ weight: 65, reps: 8 }]),
    ];
    expect(exerciseProgress(logs, '0025', '2026-09-27').values).toEqual([60, null, 65]);
  });

  it('keeps the most recent days only', () => {
    const logs = Array.from({ length: 15 }, (_, i) => log(`2026-09-${String(i + 10).padStart(2, '0')}`, [{ weight: 50 + i, reps: 5 }]));
    const progress = exerciseProgress(logs, '0025', '2026-09-30', 12);
    expect(progress.dates).toHaveLength(12);
    expect(progress.dates[0]).toBe('2026-09-13');
    expect(progress.values.at(-1)).toBe(64);
  });
});
