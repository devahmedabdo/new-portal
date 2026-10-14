import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { PlannedExercise, WorkoutSet } from '../models';
import { PlanStore } from '../stores/plan.store';
import { decodePlan, encodePlan, shareLink, shareToken } from './plan-share';

const entry = (id: string, weekday: PlannedExercise['weekday'], order: number, exerciseId: string, name: string, sets: WorkoutSet[]): PlannedExercise => ({
  id,
  weekday,
  order,
  exerciseId,
  name,
  target: 'pectorals',
  equipment: 'barbell',
  sets,
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '',
});

/** Out of order on purpose: the link carries the week as it is done, not as it was stored. */
const PLAN = [
  entry('b', 6, 1, '0043', 'barbell full squat', [{ weight: 80, reps: 10, rir: 2 }, { weight: 90, reps: 8, rir: 1 }]),
  entry('a', 6, 0, '0025', 'barbell bench press', [{ weight: 60, reps: 12 }]),
  entry('c', 2, 0, '0001', 'push up', [{ weight: null, reps: 20, rir: 0 }]),
];

const plain = (json: string) => 'j' + btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('the plan as a link', () => {
  it('reads back exactly what was written — order, sets and RIR, without the device ids', async () => {
    const shared = await decodePlan(await encodePlan(PLAN));
    expect(shared).toEqual([
      { weekday: 2, exerciseId: '0001', name: 'push up', target: 'pectorals', equipment: 'barbell', sets: [{ weight: null, reps: 20, rir: 0 }] },
      { weekday: 6, exerciseId: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell', sets: [{ weight: 60, reps: 12 }] },
      {
        weekday: 6,
        exerciseId: '0043',
        name: 'barbell full squat',
        target: 'pectorals',
        equipment: 'barbell',
        sets: [{ weight: 80, reps: 10, rir: 2 }, { weight: 90, reps: 8, rir: 1 }],
      },
    ]);
  });

  it('is deflated and safe to put in an address', async () => {
    const week = Array.from({ length: 20 }, (_, i) => entry(`e${i}`, (i % 7) as PlannedExercise['weekday'], i, `00${i}`, 'barbell bench press', [{ weight: 60, reps: 10 }, { weight: 70, reps: 8 }]));
    const token = await encodePlan(week);
    expect(token).toMatch(/^z[A-Za-z0-9_-]+$/);
    // A repetitive week packs well below its plain form.
    expect(token.length).toBeLessThan(plain(JSON.stringify(week)).length / 4);
  });

  it('reads a token written where the browser could not deflate', async () => {
    const token = plain(JSON.stringify({ v: 1, p: [[1, '0025', 'barbell bench press', 'pectorals', 'barbell', [[60, 10], [null, 12, 3]]]] }));
    expect(await decodePlan(token)).toEqual([
      { weekday: 1, exerciseId: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell', sets: [{ weight: 60, reps: 10 }, { weight: null, reps: 12, rir: 3 }] },
    ]);
  });

  it('refuses a damaged or foreign token rather than importing part of a plan', async () => {
    const token = await encodePlan(PLAN);
    expect(await decodePlan(token.slice(0, -12))).toBeNull();
    expect(await decodePlan('zAAAAAAAAAA')).toBeNull();
    expect(await decodePlan('x' + token.slice(1))).toBeNull();
    // A newer version, a weekday that does not exist, a set with a negative figure.
    expect(await decodePlan(plain('{"v":2,"p":[]}'))).toBeNull();
    expect(await decodePlan(plain('{"v":1,"p":[[9,"0025","a","b","c",[[60,10]]]]}'))).toBeNull();
    expect(await decodePlan(plain('{"v":1,"p":[[1,"0025","a","b","c",[[60,-1]]]]}'))).toBeNull();
    expect(await decodePlan(plain('{"v":1,"p":[[1,"0025","a","b","c",[[60,10]]],"junk"]}'))).toBeNull();
  });

  it('finds the token in a pasted link, its fragment, or on its own', () => {
    expect(shareToken('http://192.168.1.5:4304/exercises/plan#share=zAbC-_123456')).toBe('zAbC-_123456');
    expect(shareToken('  My plan:\nhttps://fit.example/exercises/plan#share=jEyJ2IjoxfQ  ')).toBe('jEyJ2IjoxfQ');
    expect(shareToken('#share=zAbCdEf12345')).toBe('zAbCdEf12345');
    expect(shareToken('zAbCdEf12345')).toBe('zAbCdEf12345');
    expect(shareToken('hello')).toBeNull();
    expect(shareToken('#tab=meals')).toBeNull();
    expect(shareToken(null)).toBeNull();
  });

  it('links to the plan page of the same app', () => {
    expect(shareLink('http://192.168.1.5:4304/', 'zAbC')).toBe('http://192.168.1.5:4304/exercises/plan#share=zAbC');
  });
});

describe('importing a shared plan', () => {
  beforeEach(() => localStorage.clear());

  function fresh() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    return TestBed.inject(PlanStore);
  }

  it('replaces the whole plan, each day in the shared order, with ids of its own', async () => {
    const plan = fresh();
    plan.add(3, { id: '9999', name: 'old one', target: '', equipment: '' });

    const shared = (await decodePlan(await encodePlan(PLAN)))!;
    expect(plan.replaceWith(shared)).toBe(3);

    const after = fresh();
    expect(after.forDay(3)).toEqual([]);
    expect(after.forDay(6).map((e) => [e.exerciseId, e.order])).toEqual([
      ['0025', 0],
      ['0043', 1],
    ]);
    expect(after.forDay(6)[1].sets).toEqual([{ weight: 80, reps: 10, rir: 2 }, { weight: 90, reps: 8, rir: 1 }]);
    expect(after.all().map((e) => e.id)).not.toContain('a');
  });
});
