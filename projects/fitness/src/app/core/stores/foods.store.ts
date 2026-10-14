/** The food list: the built-in table plus whatever the user adds. */
import { Injectable, computed } from '@angular/core';

import { Collection, newId, nowIso } from '../local-db';
import { Food, FoodUnit, LocalizedName, Macros } from '../models';
import { BUILT_IN_FOODS } from '../nutrition/foods';

export interface FoodInput {
  name: string;
  unit: FoodUnit;
  per: number;
  values: Macros;
}

@Injectable({ providedIn: 'root' })
export class FoodsStore {
  private readonly custom = new Collection<Food>('foods');

  /** The user's own foods first — they are the ones typed in because they are eaten. */
  readonly all = computed<readonly Food[]>(() => [...this.custom.rows(), ...BUILT_IN_FOODS]);
  readonly customFoods = this.custom.rows;

  byId(id: string | null): Food | undefined {
    if (!id) return undefined;
    return this.custom.byId(id) ?? BUILT_IN_FOODS.find((f) => f.id === id);
  }

  create(input: FoodInput): Food {
    return this.custom.insert({ ...this.normalize(input), id: newId(), custom: true, createdAt: nowIso() });
  }

  update(id: string, input: FoodInput): Food | undefined {
    return this.custom.update(id, this.normalize(input));
  }

  remove(id: string): void {
    this.custom.remove(id);
  }

  private normalize(input: FoodInput): Pick<Food, 'name' | 'unit' | 'per' | 'values'> {
    const name = input.name.trim();
    // One name serves both languages: the user types it once, in theirs.
    const localized: LocalizedName = { ar: name, en: name };
    const n = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
    return {
      name: localized,
      unit: input.unit,
      per: input.per > 0 ? input.per : input.unit === 'g' || input.unit === 'ml' ? 100 : 1,
      values: {
        calories: n(input.values.calories),
        protein: n(input.values.protein),
        carbs: n(input.values.carbs),
        fat: n(input.values.fat),
      },
    };
  }
}
