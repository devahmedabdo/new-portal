import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { dbKey } from '../local-db';
import { walkingSpeed } from '../training/training';
import { DayLogStore } from './day-log.store';
import { ProfileStore } from './profile.store';

/**
 * The day's water and walk. As with the other stores, the test that matters
 * is the round trip: write through one injector, read back through a fresh
 * one — which is what closing and reopening the app does.
 */

function fresh() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  return { days: TestBed.inject(DayLogStore), profile: TestBed.inject(ProfileStore) };
}

const DAY = '2026-09-27';
const stored = () => JSON.parse(localStorage.getItem(dbKey('dayLogs')) ?? '[]');

beforeEach(() => localStorage.clear());

describe('water', () => {
  it('adds up a glass at a time and survives a reload', () => {
    const { days } = fresh();
    days.addWater(DAY, 250);
    days.addWater(DAY, 500);

    expect(fresh().days.waterFor(DAY)).toBe(750);
  });

  it('keeps each day to itself', () => {
    const { days } = fresh();
    days.addWater(DAY, 500);
    days.addWater('2026-09-26', 250);
    expect(days.waterFor(DAY)).toBe(500);
    expect(days.waterFor('2026-09-26')).toBe(250);
  });

  it('takes a glass back, never below zero, and drops the emptied day', () => {
    const { days } = fresh();
    days.addWater(DAY, 250);
    days.addWater(DAY, -500);
    expect(days.waterFor(DAY)).toBe(0);
    expect(stored()).toEqual([]);
  });

  it('is measured against the target from the weight', () => {
    const { days, profile } = fresh();
    profile.setWeight(80);
    days.addWater(DAY, 1000);
    // 80 × 35 = 2800.
    expect(days.water(() => DAY)()).toMatchObject({ consumed: 1000, target: 2800, remaining: 1800, level: 'short' });
  });
});

describe('the walk', () => {
  it('stores the distance and the time, each on its own', () => {
    const { days } = fresh();
    days.setWalk(DAY, 'walkKm', 4.5);
    days.setWalk(DAY, 'walkMinutes', 50);

    expect(fresh().days.forDay(DAY)).toMatchObject({ walkKm: 4.5, walkMinutes: 50, waterMl: 0 });
  });

  it('shares the day with the water', () => {
    const { days } = fresh();
    days.addWater(DAY, 500);
    days.setWalk(DAY, 'walkMinutes', 30);
    expect(stored()).toHaveLength(1);
    expect(days.forDay(DAY)).toMatchObject({ waterMl: 500, walkMinutes: 30, walkKm: null });
  });

  it('clears one figure without losing the other, and the day once both are gone', () => {
    const { days } = fresh();
    days.setWalk(DAY, 'walkKm', 3);
    days.setWalk(DAY, 'walkMinutes', 40);
    days.setWalk(DAY, 'walkKm', null);
    expect(days.forDay(DAY)).toMatchObject({ walkKm: null, walkMinutes: 40 });

    days.setWalk(DAY, 'walkMinutes', null);
    expect(stored()).toEqual([]);
  });

  it('works out the average speed only with both figures', () => {
    // 5 km in 60 min; 4.5 km in 50 min = 5.4 km/h.
    expect(walkingSpeed(5, 60)).toBe(5);
    expect(walkingSpeed(4.5, 50)).toBe(5.4);
    expect(walkingSpeed(5, null)).toBeNull();
    expect(walkingSpeed(null, 30)).toBeNull();
    expect(walkingSpeed(5, 0)).toBeNull();
  });
});
