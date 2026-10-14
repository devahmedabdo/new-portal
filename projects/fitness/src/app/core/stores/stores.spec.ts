import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { dbKey } from '../local-db';
import { MealItem } from '../models';
import { BUILT_IN_FOODS } from '../nutrition/foods';
import { FoodsStore } from './foods.store';
import { MealsStore, suggestMealType } from './meals.store';
import { ProfileStore } from './profile.store';

/**
 * The stores keep what the user logs on the phone. The test that matters is
 * the round trip: write through one injector, read back through a fresh one —
 * which is what closing and reopening the app does.
 */

function fresh() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  return {
    meals: TestBed.inject(MealsStore),
    foods: TestBed.inject(FoodsStore),
    profile: TestBed.inject(ProfileStore),
  };
}

const line = (quantity: number): MealItem => ({
  id: String(Math.random()),
  foodId: 'builtin-chicken',
  name: { ar: 'دجاج مطبوخ', en: 'Chicken (cooked)' },
  unit: 'g',
  per: 100,
  values: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
  quantity,
});

beforeEach(() => localStorage.clear());

describe('meals persist', () => {
  it('survives a reload', () => {
    const { meals } = fresh();
    meals.create({ date: '2026-09-27', type: 'lunch', items: [line(200)], note: ' after gym ' });

    const reopened = fresh().meals;
    const [saved] = reopened.forDay('2026-09-27');
    expect(saved.items[0].quantity).toBe(200);
    expect(saved.note).toBe('after gym');
    expect(reopened.totalsFor('2026-09-27').calories).toBeCloseTo(330);
  });

  it('drops empty lines rather than storing them', () => {
    const { meals } = fresh();
    const saved = meals.create({ date: '2026-09-27', type: 'snack', items: [line(0), line(50)], note: '' });
    expect(saved.items).toHaveLength(1);
  });

  it('edits and deletes', () => {
    const { meals } = fresh();
    const saved = meals.create({ date: '2026-09-27', type: 'dinner', items: [line(100)], note: '' });
    meals.update(saved.id, { date: '2026-09-27', type: 'dinner', items: [line(300)], note: '' });
    expect(fresh().meals.totalsFor('2026-09-27').calories).toBeCloseTo(495);

    const again = fresh().meals;
    again.remove(saved.id);
    expect(fresh().meals.forDay('2026-09-27')).toEqual([]);
  });

  it('orders a day by meal, breakfast first', () => {
    const { meals } = fresh();
    meals.create({ date: '2026-09-27', type: 'dinner', items: [line(100)], note: '' });
    meals.create({ date: '2026-09-27', type: 'breakfast', items: [line(100)], note: '' });
    expect(meals.forDay('2026-09-27').map((m) => m.type)).toEqual(['breakfast', 'dinner']);
  });

  it('does not take the app down on a corrupt entry', () => {
    localStorage.setItem(dbKey('meals'), '{not json');
    expect(fresh().meals.all()).toEqual([]);
  });
});

describe('the profile and its targets', () => {
  it('saves, cleans and derives targets', () => {
    const { profile } = fresh();
    profile.save({
      name: '  Ahmed ',
      weightKg: 82,
      heightCm: 178,
      age: 29,
      gender: 'male',
      activity: 'moderate',
      goal: 'muscle',
      calorieOverride: 0,
      proteinOverride: -5,
      carbsOverride: null,
      fatOverride: null,
    });

    const reopened = fresh().profile;
    expect(reopened.profile().name).toBe('Ahmed');
    // Zero and negative overrides mean "use the calculation".
    expect(reopened.profile().calorieOverride).toBeNull();
    expect(reopened.profile().proteinOverride).toBeNull();
    expect(reopened.complete()).toBe(true);
    expect(reopened.targets()?.calories.value).toBe(3030);
  });

  it('has no targets on a fresh install', () => {
    const { profile } = fresh();
    expect(profile.complete()).toBe(false);
    expect(profile.targets()).toBeNull();
  });
});

describe('the day summary', () => {
  it('measures a day against the profile', () => {
    const { profile, meals } = fresh();
    profile.save({
      name: '',
      weightKg: 82,
      heightCm: 178,
      age: 29,
      gender: 'male',
      activity: 'moderate',
      goal: 'muscle',
      calorieOverride: null,
      proteinOverride: null,
      carbsOverride: 100,
      fatOverride: null,
    });
    const rice = { ...line(400), values: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 } };
    meals.create({ date: '2026-09-27', type: 'lunch', items: [rice], note: '' });

    const summary = meals.summaryFor('2026-09-27');
    // 400 g of rice is 112 g of carbs against a 100 g limit.
    expect(summary.statuses.carbs.level).toBe('over');
    expect(summary.alerts[0]).toMatchObject({ key: 'carbs', level: 'over', severity: 'error' });
  });
});

describe('foods', () => {
  it('lists the user’s foods first, then the built-in table', () => {
    const { foods } = fresh();
    const mine = foods.create({ name: ' Protein bar ', unit: 'piece', per: 1, values: { calories: 200, protein: 20, carbs: 22, fat: 6 } });
    expect(foods.all()[0].id).toBe(mine.id);
    expect(foods.all()).toHaveLength(BUILT_IN_FOODS.length + 1);
    expect(fresh().foods.byId(mine.id)?.name).toEqual({ ar: 'Protein bar', en: 'Protein bar' });
    expect(foods.byId('builtin-egg')?.values.calories).toBe(70);
  });

  it('deleting a food leaves the meals that used it unchanged', () => {
    const { foods, meals } = fresh();
    const mine = foods.create({ name: 'Shake', unit: 'ml', per: 100, values: { calories: 80, protein: 8, carbs: 6, fat: 2 } });
    meals.create({
      date: '2026-09-27',
      type: 'snack',
      items: [{ ...line(300), foodId: mine.id, per: mine.per, values: mine.values }],
      note: '',
    });
    foods.remove(mine.id);
    // The meal kept its own copy of the food's values.
    expect(fresh().meals.totalsFor('2026-09-27').calories).toBeCloseTo(240);
  });
});

describe('the suggested meal', () => {
  it('follows the hour', () => {
    expect(suggestMealType(new Date(2026, 8, 27, 8))).toBe('breakfast');
    expect(suggestMealType(new Date(2026, 8, 27, 13))).toBe('lunch');
    expect(suggestMealType(new Date(2026, 8, 27, 20))).toBe('dinner');
    expect(suggestMealType(new Date(2026, 8, 27, 16, 30))).toBe('snack');
  });
});
