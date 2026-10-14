import { describe, expect, it } from 'vitest';

import { UserProfile } from '../models';
import { KCAL_PER_G, MIN_DAILY_CALORIES, calculateBMI, calculateBMR, calculateTargets } from './targets';

/**
 * The targets every warning in the app is measured against. A wrong figure
 * here is a user told to stop eating carbs at lunch, or never told at all.
 */

const profile = (patch: Partial<UserProfile> = {}): UserProfile => ({
  name: '',
  weightKg: 82,
  heightCm: 178,
  age: 29,
  gender: 'male',
  activity: 'moderate',
  goal: 'muscle',
  calorieOverride: null,
  proteinOverride: null,
  carbsOverride: null,
  fatOverride: null,
  updatedAt: '',
  ...patch,
});

describe('BMI and BMR', () => {
  it('computes BMI to one decimal', () => {
    // 82 / 1.78² = 25.88…
    expect(calculateBMI(82, 178)).toBe(25.9);
  });

  it('has no BMI without weight or height', () => {
    expect(calculateBMI(null, 178)).toBeNull();
    expect(calculateBMI(82, 0)).toBeNull();
  });

  it('uses Mifflin–St Jeor, with the sex constant', () => {
    // 10·82 + 6.25·178 − 5·29 = 1787.5; +5 for men, −161 for women.
    expect(calculateBMR(profile())).toBe(1793);
    expect(calculateBMR(profile({ gender: 'female' }))).toBe(1627);
  });

  it('has no BMR with any input missing', () => {
    expect(calculateBMR(profile({ age: null }))).toBeNull();
    expect(calculateBMR(profile({ heightCm: null }))).toBeNull();
    expect(calculateBMR(profile({ weightKg: null }))).toBeNull();
  });
});

describe('daily targets', () => {
  it('builds calories from BMR × activity + the goal', () => {
    const t = calculateTargets(profile())!;
    expect(t.calories.bmr).toBe(1793);
    expect(t.calories.activityFactor).toBe(1.55);
    // 1793 × 1.55 = 2779 → 2780; +250 to build muscle.
    expect(t.calories.maintenance).toBe(2780);
    expect(t.calories.adjustment).toBe(250);
    expect(t.calories.value).toBe(3030);
  });

  it('sets protein per kg by goal, fat as a share, carbs as the rest', () => {
    const t = calculateTargets(profile())!;
    expect(t.protein.value).toBe(164); // 82 kg × 2 g
    expect(t.fat.value).toBe(84); // 3030 × 25% ÷ 9
    expect(t.carbs.value).toBe(405); // (3030 − 164·4 − 84·9) ÷ 4
  });

  it('adds up: the three macros account for the calories', () => {
    const t = calculateTargets(profile({ goal: 'lose', activity: 'light' }))!;
    const fromMacros =
      t.protein.value * KCAL_PER_G.protein + t.carbs.value * KCAL_PER_G.carbs + t.fat.value * KCAL_PER_G.fat;
    // Each macro is rounded to a whole gram, so allow a few kcal of rounding.
    expect(Math.abs(fromMacros - t.calories.value)).toBeLessThanOrEqual(10);
  });

  it('never goes below the calorie floor, and says so', () => {
    const t = calculateTargets(
      profile({ weightKg: 45, heightCm: 150, age: 60, gender: 'female', activity: 'sedentary', goal: 'lose' }),
    )!;
    expect(t.calories.value).toBe(MIN_DAILY_CALORIES);
    expect(t.calories.floored).toBe(true);
  });

  it('lets each target be overridden, and flows the rest from it', () => {
    const t = calculateTargets(profile({ calorieOverride: 2000 }))!;
    expect(t.calories.value).toBe(2000);
    expect(t.calories.overridden).toBe(true);
    // Fat follows the overridden calories; carbs take what is left.
    expect(t.fat.value).toBe(56);
    expect(t.carbs.value).toBe(210);

    const carbs = calculateTargets(profile({ carbsOverride: 150 }))!;
    expect(carbs.carbs.value).toBe(150);
    expect(carbs.carbs.overridden).toBe(true);
  });

  it('never asks for negative carbs', () => {
    const t = calculateTargets(profile({ calorieOverride: 1500, proteinOverride: 400 }))!;
    expect(t.carbs.value).toBe(0);
  });

  it('is null until weight, height and age are known', () => {
    expect(calculateTargets(null)).toBeNull();
    expect(calculateTargets(profile({ age: null }))).toBeNull();
    expect(calculateTargets(profile({ weightKg: null }))).toBeNull();
  });
});
