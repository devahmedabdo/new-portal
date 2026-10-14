/** Meals, and each day's totals against the targets. */
import { Injectable, computed, inject } from '@angular/core';

import { Collection, newId, nowIso } from '../local-db';
import { Meal, MealItem, MealType } from '../models';
import { dayAlerts, dayMacros, dayStatuses } from '../nutrition/totals';
import { ProfileStore } from './profile.store';

export interface MealInput {
  date: string;
  type: MealType;
  items: MealItem[];
  note: string;
}

export const MEAL_TYPES: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** The meal most likely being logged at this hour — only a default, always changeable. */
export function suggestMealType(date: Date = new Date()): MealType {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 18 && hour < 23) return 'dinner';
  return 'snack';
}

@Injectable({ providedIn: 'root' })
export class MealsStore {
  private readonly meals = new Collection<Meal>('meals');
  private readonly profile = inject(ProfileStore);

  readonly all = this.meals.rows;

  byId(id: string): Meal | undefined {
    return this.meals.byId(id);
  }

  /** The meals of one day, in the order they are eaten. */
  forDay(date: string): Meal[] {
    return this.all()
      .filter((meal) => meal.date === date)
      .sort(
        (a, b) =>
          MEAL_TYPES.indexOf(a.type) - MEAL_TYPES.indexOf(b.type) || a.createdAt.localeCompare(b.createdAt),
      );
  }

  totalsFor(date: string) {
    return dayMacros(this.all(), date);
  }

  /** Totals, per-macro status and alerts for one day — what the Today screen shows. */
  summaryFor(date: string) {
    const totals = this.totalsFor(date);
    const statuses = dayStatuses(totals, this.profile.targets());
    return { totals, statuses, alerts: dayAlerts(statuses) };
  }

  /** A reactive version of `summaryFor`, for a screen that shows one day. */
  summary(date: () => string) {
    return computed(() => this.summaryFor(date()));
  }

  create(input: MealInput): Meal {
    const now = nowIso();
    return this.meals.insert({ ...this.clean(input), id: newId(), createdAt: now, updatedAt: now });
  }

  update(id: string, input: MealInput): Meal | undefined {
    return this.meals.update(id, { ...this.clean(input), updatedAt: nowIso() });
  }

  remove(id: string): void {
    this.meals.remove(id);
  }

  private clean(input: MealInput): MealInput {
    return {
      date: input.date,
      type: input.type,
      note: input.note.trim(),
      // An empty line — no quantity, or nothing in it — is noise, not food.
      items: input.items.filter((item) => item.quantity > 0 && item.per > 0),
    };
  }
}
