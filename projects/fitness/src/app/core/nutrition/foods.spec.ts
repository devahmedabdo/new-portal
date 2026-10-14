import { describe, expect, it } from 'vitest';

import { BUILT_IN_FOODS, normalizeSearch, searchFoods } from './foods';

describe('the built-in food table', () => {
  it('has unique ids', () => {
    const ids = BUILT_IN_FOODS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('describes weighed foods per 100 and counted ones per 1', () => {
    for (const food of BUILT_IN_FOODS) {
      expect(food.per, food.name.en).toBe(food.unit === 'g' || food.unit === 'ml' ? 100 : 1);
    }
  });

  it('has both names on every food', () => {
    for (const food of BUILT_IN_FOODS) {
      expect(food.name.ar.trim(), food.id).not.toBe('');
      expect(food.name.en.trim(), food.id).not.toBe('');
    }
  });

  /*
   * The energy in the macros should roughly match the stated calories.
   *
   * This is the check that catches a transcription slip — the old table was
   * per GRAM, so a value copied without the × 100 is off by a factor of a
   * hundred and would pass every other test. Fibre makes vegetables run a
   * little high, hence the generous band.
   */
  it('states calories consistent with its own protein, carbs and fat', () => {
    for (const food of BUILT_IN_FOODS) {
      const { calories, protein, carbs, fat } = food.values;
      const fromMacros = protein * 4 + carbs * 4 + fat * 9;
      expect(Math.abs(fromMacros - calories), food.name.en).toBeLessThanOrEqual(Math.max(calories * 0.35, 15));
    }
  });
});

describe('searching foods', () => {
  it('folds the Arabic spellings people type interchangeably', () => {
    expect(normalizeSearch('أرز')).toBe(normalizeSearch('ارز'));
    expect(normalizeSearch('كينوا مطبوخة')).toBe(normalizeSearch('كينوا مطبوخه'));
    expect(normalizeSearch('عَسَل')).toBe('عسل');
  });

  it('finds a food by its Arabic or its English name', () => {
    expect(searchFoods(BUILT_IN_FOODS, 'ارز').map((f) => f.id)).toContain('builtin-rice');
    expect(searchFoods(BUILT_IN_FOODS, 'CHICKEN').map((f) => f.id)).toEqual(['builtin-chicken']);
  });

  it('needs every word to match', () => {
    const ids = searchFoods(BUILT_IN_FOODS, 'white rice').map((f) => f.id);
    expect(ids).toEqual(['builtin-rice']);
  });

  it('ranks the exact food above a longer name that merely contains it', () => {
    // "موز" is banana; "جبنة موزاريلا" only starts one of its words with it.
    const ids = searchFoods(BUILT_IN_FOODS, 'موز').map((f) => f.id);
    expect(ids[0]).toBe('builtin-banana');
    expect(ids).toContain('builtin-mozzarella');
  });

  it('returns everything for an empty query', () => {
    expect(searchFoods(BUILT_IN_FOODS, '  ')).toHaveLength(BUILT_IN_FOODS.length);
  });
});
