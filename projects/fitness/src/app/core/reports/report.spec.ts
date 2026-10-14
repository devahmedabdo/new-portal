import { describe, expect, it } from 'vitest';

import { ExerciseLog, Meal, MealItem, Measurement } from '../models';
import {
  nutritionSeries,
  percentChange,
  previousWindow,
  reportWindow,
  summarizeReport,
  trainingSeries,
  weightSeries,
} from './report';

const TODAY = '2026-09-27';

const item = (calories: number, carbs = 0, protein = 0): MealItem => ({
  id: String(Math.random()),
  foodId: null,
  name: { ar: 'x', en: 'x' },
  unit: 'piece',
  per: 1,
  values: { calories, protein, carbs, fat: 0 },
  quantity: 1,
});

const meal = (date: string, ...items: MealItem[]): Meal => ({
  id: String(Math.random()),
  date,
  type: 'lunch',
  items,
  note: '',
  createdAt: '',
  updatedAt: '',
});

const weighIn = (date: string, weightKg: number): Measurement => ({
  id: date,
  date,
  weightKg,
  bodyFatPct: null,
  waistCm: null,
  chestCm: null,
  armCm: null,
  hipsCm: null,
  thighCm: null,
  note: '',
  createdAt: '',
  updatedAt: '',
});

const training = (date: string, sets: ExerciseLog['sets']): ExerciseLog => ({
  id: date + Math.random(),
  date,
  exerciseId: 'bench',
  name: 'bench',
  target: '',
  equipment: '',
  sets,
  createdAt: '',
  updatedAt: '',
});

describe('report windows', () => {
  it('covers 7 days, 30 days, this month to date, and six months', () => {
    expect(reportWindow('week', TODAY)).toMatchObject({ from: '2026-09-21', to: TODAY, bucket: 'day' });
    expect(reportWindow('week', TODAY).buckets).toHaveLength(7);
    expect(reportWindow('month', TODAY).days).toHaveLength(30);
    expect(reportWindow('thisMonth', TODAY)).toMatchObject({ from: '2026-09-01' });
    expect(reportWindow('thisMonth', TODAY).days).toHaveLength(27);
    // Six months back is 28 March; widened to whole weeks, 23 March.
    expect(reportWindow('sixMonths', TODAY).from).toBe('2026-03-23');
  });

  it('draws six months as weeks that end today', () => {
    const w = reportWindow('sixMonths', TODAY);
    expect(w.bucket).toBe('week');
    expect(w.buckets).toHaveLength(27);
    // Whole weeks only: no stub at the start.
    expect(w.buckets.every((b) => b.days.length === 7)).toBe(true);
    expect(w.buckets.at(-1)!.days.at(-1)).toBe(TODAY);
    // Every day in exactly one bucket.
    expect(w.buckets.flatMap((b) => b.days)).toEqual(w.days);
  });

  it('compares with the same length just before', () => {
    const prev = previousWindow(reportWindow('week', TODAY));
    expect(prev).toMatchObject({ from: '2026-09-14', to: '2026-09-20' });
    expect(prev.days).toHaveLength(7);
  });
});

describe('series', () => {
  const window = reportWindow('week', TODAY);

  it('averages nutrition over logged days, leaving the rest as gaps', () => {
    const meals = [meal('2026-09-25', item(1500), item(500)), meal(TODAY, item(1800))];
    const calories = nutritionSeries(meals, window, 'calories');
    expect(calories.at(-3)).toBe(2000);
    expect(calories.at(-1)).toBe(1800);
    // A day with no meal is NOT a zero-calorie day.
    expect(calories.at(-2)).toBeNull();
  });

  it('averages a week over the days actually logged in it', () => {
    const sixMonths = reportWindow('sixMonths', TODAY);
    const lastWeek = sixMonths.buckets.at(-1)!.days;
    const meals = [meal(lastWeek[0], item(2000)), meal(lastWeek[1], item(1000))];
    expect(nutritionSeries(meals, sixMonths, 'calories').at(-1)).toBe(1500);
  });

  it('takes the last weighing of a bucket', () => {
    const sixMonths = reportWindow('sixMonths', TODAY);
    const lastWeek = sixMonths.buckets.at(-1)!.days;
    const weights = weightSeries([weighIn(lastWeek[0], 84), weighIn(lastWeek[3], 83.5)], sixMonths);
    expect(weights.at(-1)).toBe(83.5);
    expect(weights.at(-2)).toBeNull();
  });

  it('leaves a rest day out, but counts a week without training as 0 kg', () => {
    const volume = trainingSeries([training(TODAY, [{ weight: 60, reps: 10 }, { weight: 60, reps: null }])], window, 'volume');
    expect(volume.at(-1)).toBe(600);
    expect(volume.at(-2)).toBeNull();
    const weekly = trainingSeries([training(TODAY, [{ weight: 60, reps: 10 }])], reportWindow('sixMonths', TODAY), 'volume');
    expect(weekly.at(-1)).toBe(600);
    expect(weekly.at(-2)).toBe(0);
  });
});

describe('the summary', () => {
  it('counts logged days against the targets', () => {
    const w = reportWindow('week', TODAY);
    const targets = { calories: { value: 2000 }, protein: { value: 100 }, carbs: { value: 200 }, fat: { value: 60 } } as never;
    const summary = summarizeReport(
      w,
      {
        meals: [
          meal('2026-09-25', item(1900, 150, 120)),
          meal('2026-09-26', item(2600, 260, 80)),
          meal('2026-09-20', item(9999)), // outside the window
        ],
        measurements: [weighIn('2026-09-21', 84), weighIn(TODAY, 83.2)],
        logs: [training('2026-09-22', [{ weight: 50, reps: 10 }]), training(TODAY, [{ weight: null, reps: 20 }])],
      },
      targets,
    );
    expect(summary).toMatchObject({
      totalDays: 7,
      loggedDays: 2,
      withinCalories: 1,
      withinCarbs: 1,
      proteinMet: 1,
      weightFirst: 84,
      weightLast: 83.2,
      weightChange: -0.8,
      trainingDays: 2,
      sets: 2,
      volume: 500,
    });
    expect(summary.average?.calories).toBe(2250);
  });

  it('works out a percentage change only against a real previous figure', () => {
    expect(percentChange(1800, 2000)).toBe(-10);
    expect(percentChange(1800, null)).toBeNull();
    expect(percentChange(1800, 0)).toBeNull();
  });
});
