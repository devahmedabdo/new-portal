import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ExerciseLogStore } from './exercise-log.store';
import { MeasurementValues, MeasurementsStore } from './measurements.store';
import { ProfileStore } from './profile.store';

/** Round trips through localStorage, as closing and reopening the app does. */
function fresh() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  return {
    logs: TestBed.inject(ExerciseLogStore),
    measurements: TestBed.inject(MeasurementsStore),
    profile: TestBed.inject(ProfileStore),
  };
}

const bench = { id: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell' };

const values = (patch: Partial<MeasurementValues>): MeasurementValues => ({
  weightKg: null,
  bodyFatPct: null,
  waistCm: null,
  chestCm: null,
  armCm: null,
  hipsCm: null,
  thighCm: null,
  note: '',
  ...patch,
});

beforeEach(() => localStorage.clear());

describe('the exercise log', () => {
  it('starts a new exercise with one empty set', () => {
    const { logs } = fresh();
    const added = logs.add('2026-09-27', bench);
    expect(added.sets).toEqual([{ weight: null, reps: null }]);
  });

  it('pre-fills the sets from last time, and keeps them across a reload', () => {
    const { logs } = fresh();
    const monday = logs.add('2026-09-21', bench);
    logs.setSets(monday.id, [
      { weight: 60, reps: 12 },
      { weight: 70, reps: 8 },
      { weight: null, reps: null },
    ]);

    const reopened = fresh().logs;
    const today = reopened.add('2026-09-27', bench);
    // The unfinished row from Monday is not carried over.
    expect(today.sets).toEqual([
      { weight: 60, reps: 12 },
      { weight: 70, reps: 8 },
    ]);
    expect(fresh().logs.summaryFor('2026-09-27')).toEqual({ exercises: 1, sets: 2, volume: 60 * 12 + 70 * 8 });
  });

  it('carries the reps in reserve over with the sets, and leaves a set without one without', () => {
    const { logs } = fresh();
    const monday = logs.add('2026-09-21', bench);
    logs.setSets(monday.id, [
      { weight: 60, reps: 12, rir: 3 },
      { weight: 70, reps: 8, rir: null },
    ]);
    expect(fresh().logs.add('2026-09-27', bench).sets).toEqual([
      { weight: 60, reps: 12, rir: 3 },
      { weight: 70, reps: 8 },
    ]);
  });

  it('removes an exercise from its day only', () => {
    const { logs } = fresh();
    const a = logs.add('2026-09-27', bench);
    logs.add('2026-09-26', bench);
    logs.remove(a.id);
    expect(fresh().logs.forDay('2026-09-27')).toEqual([]);
    expect(fresh().logs.forDay('2026-09-26')).toHaveLength(1);
  });
});

describe('measurements', () => {
  it('keeps one record per day, replacing it on a second save', () => {
    const { measurements } = fresh();
    measurements.save('2026-09-27', values({ weightKg: 82, waistCm: 90 }));
    measurements.save('2026-09-27', values({ weightKg: 81.6, waistCm: 89 }));
    const reopened = fresh().measurements;
    expect(reopened.all()).toHaveLength(1);
    expect(reopened.forDay('2026-09-27')).toMatchObject({ weightKg: 81.6, waistCm: 89 });
  });

  it('removes a day saved with nothing in it', () => {
    const { measurements } = fresh();
    measurements.save('2026-09-27', values({ weightKg: 82 }));
    expect(measurements.save('2026-09-27', values({}))).toBeNull();
    expect(fresh().measurements.all()).toEqual([]);
  });

  it('makes the latest weight the one the targets use', () => {
    const { measurements, profile } = fresh();
    profile.save({
      name: '', weightKg: 90, heightCm: 178, age: 29, gender: 'male', activity: 'moderate', goal: 'lose',
      calorieOverride: null, proteinOverride: null, carbsOverride: null, fatOverride: null,
    });
    measurements.save('2026-09-20', values({ weightKg: 86 }));
    measurements.save('2026-09-27', values({ weightKg: 84.5 }));
    // An OLDER day saved afterwards does not move the current weight back.
    measurements.save('2026-09-10', values({ weightKg: 88 }));

    expect(fresh().profile.profile().weightKg).toBe(84.5);
  });

  it('records a weight from the profile without losing the day’s other figures', () => {
    const { measurements } = fresh();
    measurements.save('2026-09-27', values({ waistCm: 88, note: 'morning' }));
    measurements.recordWeight('2026-09-27', 83);
    expect(fresh().measurements.forDay('2026-09-27')).toMatchObject({ weightKg: 83, waistCm: 88, note: 'morning' });
  });
});
