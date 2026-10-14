import { describe, expect, it } from 'vitest';

import { ExerciseLog } from '../models';
import { describeSets, previousLog, setVolume, summarizeDay } from './training';

const log = (id: string, date: string, createdAt: string, sets: ExerciseLog['sets'], exerciseId = 'bench'): ExerciseLog => ({
  id,
  date,
  exerciseId,
  name: 'barbell bench press',
  target: 'pectorals',
  equipment: 'barbell',
  sets,
  createdAt,
  updatedAt: createdAt,
});

describe('a day of training', () => {
  it('counts only sets with reps, and weight × reps as volume', () => {
    const day = summarizeDay([
      log('a', '2026-09-27', '1', [
        { weight: 60, reps: 12 },
        { weight: 70, reps: 10 },
        { weight: null, reps: null }, // planned, not done
      ]),
      log('b', '2026-09-27', '2', [{ weight: null, reps: 20 }], 'pushup'), // body weight: a set, no volume
    ]);
    expect(day).toEqual({ exercises: 2, sets: 3, volume: 60 * 12 + 70 * 10 });
  });

  it('gives a body-weight set no counted weight', () => {
    expect(setVolume({ weight: null, reps: 15 })).toBe(0);
  });
});

describe('last time', () => {
  const history = [
    log('old', '2026-09-20', '2026-09-20T10:00', [{ weight: 60, reps: 10 }]),
    log('recent', '2026-09-24', '2026-09-24T10:00', [{ weight: 65, reps: 8 }]),
    log('other', '2026-09-26', '2026-09-26T10:00', [{ weight: 20, reps: 12 }], 'curl'),
    log('empty', '2026-09-25', '2026-09-25T10:00', [{ weight: null, reps: null }]),
  ];

  it('is the most recent earlier session of the same exercise with real sets', () => {
    const today = log('now', '2026-09-27', '2026-09-27T10:00', []);
    expect(previousLog(history, today)?.id).toBe('recent');
  });

  it('is never the session being filled in, nor a later one', () => {
    const midWeek = log('mid', '2026-09-22', '2026-09-22T10:00', []);
    expect(previousLog(history, midWeek)?.id).toBe('old');
    expect(previousLog(history, history[1])?.id).toBe('old');
  });

  it('reads sets the way they are said', () => {
    expect(describeSets([{ weight: 60, reps: 12 }, { weight: null, reps: 15 }, { weight: 70, reps: null }])).toBe('60×12 · 15');
  });

  it('says the reps in reserve where a set has them — 0 included, a blank left out', () => {
    expect(describeSets([{ weight: 60, reps: 12, rir: 2 }, { weight: 70, reps: 8, rir: 0 }, { weight: 70, reps: 8, rir: null }])).toBe(
      '60×12 RIR 2 · 70×8 RIR 0 · 70×8',
    );
  });
});
