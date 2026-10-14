import { describe, expect, it } from 'vitest';

import { Meal, MealItem } from '../models';
import { dayAlerts, dayMacros, dayStatuses, itemMacros, macroStatus, mealMacros, roundMacros } from './totals';

const chicken: Pick<MealItem, 'values' | 'per' | 'quantity'> = {
  values: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
  per: 100,
  quantity: 200,
};

const item = (quantity: number, values = chicken.values, per = 100): MealItem => ({
  id: String(Math.random()),
  foodId: 'x',
  name: { ar: 'x', en: 'x' },
  unit: 'g',
  per,
  values,
  quantity,
});

const meal = (date: string, items: MealItem[]): Meal => ({
  id: String(Math.random()),
  date,
  type: 'lunch',
  items,
  note: '',
  createdAt: '',
  updatedAt: '',
});

describe('adding food up', () => {
  it('scales a weighed food by its quantity', () => {
    expect(roundMacros(itemMacros(chicken))).toEqual({ calories: 330, protein: 62, carbs: 0, fat: 7.2 });
  });

  it('scales a counted food per piece', () => {
    const eggs = { values: { calories: 70, protein: 6, carbs: 0.6, fat: 5 }, per: 1, quantity: 3 };
    expect(roundMacros(itemMacros(eggs))).toEqual({ calories: 210, protein: 18, carbs: 1.8, fat: 15 });
  });

  it('gives nothing for a line with no quantity or no unit size', () => {
    expect(itemMacros({ ...chicken, quantity: 0 }).calories).toBe(0);
    expect(itemMacros({ ...chicken, per: 0 }).calories).toBe(0);
  });

  it('sums a meal, and only the meals of the day asked for', () => {
    const rice = { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };
    const lunch = meal('2026-09-27', [item(200), item(150, rice)]);
    expect(roundMacros(mealMacros(lunch)).calories).toBe(330 + 195);

    const meals = [lunch, meal('2026-09-26', [item(1000)])];
    expect(roundMacros(dayMacros(meals, '2026-09-27')).calories).toBe(525);
    expect(dayMacros(meals, '2026-09-25').calories).toBe(0);
  });
});

describe('what a total means', () => {
  it('reads a goal as short until reached', () => {
    expect(macroStatus('protein', 100, 164, 'goal')).toMatchObject({ level: 'short', remaining: 64 });
    expect(macroStatus('protein', 170, 164, 'goal').level).toBe('met');
  });

  it('reads a limit as ok → near → reached → over', () => {
    expect(macroStatus('carbs', 200, 300, 'limit')).toMatchObject({ level: 'ok', remaining: 100 });
    expect(macroStatus('carbs', 275, 300, 'limit')).toMatchObject({ level: 'near', remaining: 25 });
    // At the limit, and within 2% past it, is "reached": stop.
    expect(macroStatus('carbs', 300, 300, 'limit').level).toBe('reached');
    expect(macroStatus('carbs', 305, 300, 'limit').level).toBe('reached');
    expect(macroStatus('carbs', 330, 300, 'limit')).toMatchObject({ level: 'over', over: 30 });
  });

  it('has no level without a target', () => {
    expect(macroStatus('carbs', 50, null, 'limit').level).toBe('none');
  });
});

describe('the alerts on the Today screen', () => {
  const targets = {
    calories: { value: 2000 },
    protein: { value: 150 },
    carbs: { value: 200 },
    fat: { value: 60 },
  } as never;

  it('puts a limit passed first, then one nearly reached, then protein still needed', () => {
    const statuses = dayStatuses({ calories: 1500, protein: 60, carbs: 230, fat: 56 }, targets);
    const alerts = dayAlerts(statuses);
    expect(alerts.map((a) => `${a.key}:${a.level}`)).toEqual(['carbs:over', 'fat:near', 'protein:short']);
    expect(alerts[0].amount).toBe(30);
    expect(alerts[2].amount).toBe(90);
  });

  it('does not list shortfalls before anything is eaten', () => {
    const statuses = dayStatuses({ calories: 0, protein: 0, carbs: 0, fat: 0 }, targets);
    expect(dayAlerts(statuses)).toEqual([]);
  });

  it('says nothing at all without targets', () => {
    const statuses = dayStatuses({ calories: 5000, protein: 10, carbs: 900, fat: 300 }, null);
    expect(dayAlerts(statuses)).toEqual([]);
  });
});
