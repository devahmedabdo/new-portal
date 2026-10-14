import { describe, expect, it } from 'vitest';

import { WATER_ML_PER_KG, calculateWaterTarget, waterStatus } from './water';

/**
 * The water target, and how far a day is from it. The target is the one
 * figure on the Today chart that needs only the weight, so it is tested
 * without the rest of a profile.
 */

describe('the water target', () => {
  it('is 35 ml per kg, rounded to the nearest 100 ml', () => {
    // 82 × 35 = 2870 → 2900.
    expect(calculateWaterTarget({ weightKg: 82, waterOverride: null })).toEqual({
      value: 2900,
      perKg: WATER_ML_PER_KG,
      overridden: false,
    });
  });

  it('needs the weight alone — no age or height', () => {
    expect(calculateWaterTarget({ weightKg: 60 })?.value).toBe(2100);
  });

  it('takes the override in litres', () => {
    expect(calculateWaterTarget({ weightKg: 82, waterOverride: 2.3 })).toMatchObject({ value: 2300, overridden: true });
  });

  it('has an override even without a weight', () => {
    expect(calculateWaterTarget({ weightKg: null, waterOverride: 3 })?.value).toBe(3000);
  });

  it('has nothing to say without a weight or an override', () => {
    expect(calculateWaterTarget({ weightKg: null, waterOverride: null })).toBeNull();
    expect(calculateWaterTarget({ weightKg: 0, waterOverride: 0 })).toBeNull();
    expect(calculateWaterTarget(null)).toBeNull();
  });
});

describe('the day against it', () => {
  const target = { value: 2000, perKg: WATER_ML_PER_KG, overridden: true };

  it('is short, with what is left, until the target', () => {
    expect(waterStatus(750, target)).toEqual({ consumed: 750, target: 2000, remaining: 1250, ratio: 0.375, level: 'short' });
  });

  it('is met at the target and past it — water has no limit', () => {
    expect(waterStatus(2000, target).level).toBe('met');
    expect(waterStatus(2750, target)).toMatchObject({ level: 'met', remaining: 0 });
  });

  it('has no level without a target', () => {
    expect(waterStatus(500, null)).toEqual({ consumed: 500, target: null, remaining: 0, ratio: 0, level: 'none' });
  });
});
