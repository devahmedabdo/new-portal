import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { dbKey } from '../local-db';
import { DayLogStore } from '../stores/day-log.store';
import { ExerciseLogStore } from '../stores/exercise-log.store';
import { MeasurementsStore } from '../stores/measurements.store';
import { ProfileStore } from '../stores/profile.store';
import { BACKUP_FORMAT, ReadBackup, backupFileName, backupSize, readBackup } from './backup';
import { BackupService } from './backup.service';

/** Round trips through localStorage, as closing and reopening the app does. */
function fresh() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  return {
    backup: TestBed.inject(BackupService),
    logs: TestBed.inject(ExerciseLogStore),
    measurements: TestBed.inject(MeasurementsStore),
    dayLogs: TestBed.inject(DayLogStore),
    profile: TestBed.inject(ProfileStore),
  };
}

const bench = { id: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell' };
const stored = (name: string) => JSON.parse(localStorage.getItem(dbKey(name)) ?? '[]') as { id: string; date?: string }[];
const read = (text: string) => readBackup(text) as ReadBackup;

beforeEach(() => localStorage.clear());

describe('reading a backup file', () => {
  it('says why a file is not one', () => {
    expect(readBackup('not json')).toBe('notJson');
    expect(readBackup('{"meals":[]}')).toBe('notBackup');
    expect(readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99, collections: {} }))).toBe('newer');
  });

  it('keeps what each screen can use and counts the rest', () => {
    const backup = read(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: '2026-10-07T09:00:00.000Z',
        profile: null,
        collections: {
          meals: [{ id: 'm1', date: '2026-10-01', items: [] }, { id: 'm2', date: 'yesterday', items: [] }],
          exerciseLogs: [{ id: 'l1', date: '2026-10-01', exerciseId: '0025', sets: [] }, { id: 'l2', date: '2026-10-01', sets: [] }],
          plan: [{ id: 'p1', weekday: 7, exerciseId: '0025', sets: [] }],
          foods: 'not a list',
          measurements: [null, { date: '2026-10-01' }],
        },
      }),
    );
    expect(backup.rows.meals.map((r) => r.id)).toEqual(['m1']);
    expect(backup.rows.exerciseLogs.map((r) => r.id)).toEqual(['l1']);
    expect(backup.rows.plan).toEqual([]);
    expect(backup.rows.foods).toEqual([]);
    expect(backup.skipped).toBe(5);
    expect(backupSize(backup)).toBe(2);
  });

  it('is named for the day it was made', () => {
    expect(backupFileName('2026-10-07')).toBe('fitness-backup-2026-10-07.json');
  });
});

describe('backing up and restoring', () => {
  it('carries everything to another device and back, AI key excepted', () => {
    const phone = fresh();
    const log = phone.logs.add('2026-10-01', bench);
    phone.logs.setSets(log.id, [{ weight: 60, reps: 10, rir: 2 }]);
    phone.measurements.recordWeight('2026-10-01', 81.5);
    phone.dayLogs.addWater('2026-10-01', 500);
    localStorage.setItem(dbKey('aiKey'), JSON.stringify('secret'));
    const file = JSON.stringify(fresh().backup.create());
    expect(file).not.toContain('secret');

    // A new phone: nothing on it.
    localStorage.clear();
    const restored = fresh().backup.restore(read(file));
    expect(restored).toBe(3);

    const after = fresh();
    expect(after.logs.forDay('2026-10-01')[0].sets).toEqual([{ weight: 60, reps: 10, rir: 2 }]);
    expect(after.measurements.forDay('2026-10-01')?.weightKg).toBe(81.5);
    expect(after.dayLogs.waterFor('2026-10-01')).toBe(500);
    expect(after.profile.profile().weightKg).toBe(81.5);
  });

  it('adds to what is here, replacing only what the backup also has', () => {
    const phone = fresh();
    const kept = phone.logs.add('2026-10-02', bench);
    const shared = phone.logs.add('2026-10-01', bench);
    const file = JSON.stringify(phone.backup.create());

    // After the backup: one log edited, one added.
    phone.logs.setSets(shared.id, [{ weight: 100, reps: 1 }]);
    const added = phone.logs.add('2026-10-03', bench);

    fresh().backup.restore(read(file));
    const ids = stored('exerciseLogs').map((row) => row.id);
    expect(ids).toHaveLength(3);
    expect(ids).toEqual(expect.arrayContaining([kept.id, shared.id, added.id]));
    // The backup's copy of the log it holds wins.
    expect(fresh().logs.byId(shared.id)?.sets).toEqual([{ weight: null, reps: null }]);
  });

  it("keeps one measurement a day: the backup's replaces the day's, whatever its id", () => {
    const phone = fresh();
    phone.measurements.recordWeight('2026-10-01', 80);
    const file = JSON.stringify(phone.backup.create());

    localStorage.clear();
    fresh().measurements.recordWeight('2026-10-01', 90);
    fresh().backup.restore(read(file));

    expect(stored('measurements').filter((row) => row.date === '2026-10-01')).toHaveLength(1);
    expect(fresh().measurements.forDay('2026-10-01')?.weightKg).toBe(80);
    expect(fresh().profile.profile().weightKg).toBe(80);
  });

  it("keeps the profile's weight on the latest weighing, even when that is this device's", () => {
    const phone = fresh();
    phone.measurements.recordWeight('2026-10-01', 80);
    const file = JSON.stringify(phone.backup.create());

    phone.measurements.recordWeight('2026-10-05', 78);
    fresh().backup.restore(read(file));
    // The backup's profile says 80; the scale said 78 since.
    expect(fresh().profile.profile().weightKg).toBe(78);
  });

  it('puts an unknown choice in a restored profile back to its default', () => {
    const { backup, profile } = fresh();
    backup.restore({ ...read(JSON.stringify(backup.create())), profile: { weightKg: 70, activity: 'flying', goal: 'muscle', name: 3 } as never });
    expect(profile.profile()).toMatchObject({ weightKg: 70, activity: 'moderate', goal: 'muscle', name: '' });
  });
});
