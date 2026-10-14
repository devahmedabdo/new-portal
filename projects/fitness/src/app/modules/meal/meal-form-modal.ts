import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Btn, Icon, SaControl } from '@space/ui';

import { localDateKey } from '../../core/dates';
import { newId } from '../../core/local-db';
import { Food, Macros, Meal, MealItem, MealType } from '../../core/models';
import { defaultQuantity, searchFoods } from '../../core/nutrition/foods';
import { addMacros, dayAlerts, dayMacros, dayStatuses, itemMacros, mealMacros, roundMacros } from '../../core/nutrition/totals';
import { FoodsStore } from '../../core/stores/foods.store';
import { MEAL_TYPES, MealsStore, suggestMealType } from '../../core/stores/meals.store';
import { ProfileStore } from '../../core/stores/profile.store';
import { AiEstimate } from '../../shared/ai-estimate';
import { typedNumber } from '../../shared/typed-number';
import { Toaster } from '../../shared/toaster';

export interface MealModalData {
  /** The day the meal is logged on. */
  date: string;
  /** Edit this meal; omit to add one. */
  mealId?: string;
}

/** How many search results to list — a phone screen, not a report. */
const MAX_RESULTS = 8;

/**
 * Add or edit a meal: pick foods, set quantities, see what it adds up to.
 *
 * Built for speed on a phone. A tap on a food adds a line at its usual
 * quantity (100 g, or one piece); the calories and macros follow the quantity
 * as it is typed; foods eaten recently are one tap away without searching.
 * Anything not in the list is typed in by hand as its own line.
 *
 * Before saving it shows what the meal does to the rest of the day — "you
 * will be 20 g over your carb limit" — because that is the moment the answer
 * can still change what goes on the plate.
 *
 * Signals rather than the shared form store: a meal is a growing list of
 * lines with arithmetic between them, not a fixed set of fields to save.
 */
@Component({
  selector: 'app-meal-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, ModalShell, SaControl, Btn, Icon, DecimalPipe, LocalizedPipe, AiEstimate],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('fit.meal.add') : t('fit.meal.edit')" size="lg" variant="top">
        <div class="grid gap-5">
          <!-- WHICH MEAL -->
          <div class="grid grid-cols-4 gap-1 rounded-xl bg-panel-secondary p-1" role="radiogroup" [attr.aria-label]="t('fit.meal.type')">
            @for (option of mealTypes; track option) {
              <button
                type="button"
                role="radio"
                [attr.aria-checked]="type() === option"
                class="min-h-10 rounded-lg px-1 text-xs font-medium transition-colors sm:text-sm"
                [class]="type() === option ? 'bg-panel text-ink shadow-sm' : 'text-ink-secondary'"
                (click)="type.set(option)"
              >
                {{ t('fit.mealTypes.' + option) }}
              </button>
            }
          </div>

          <!-- FIND A FOOD -->
          <div class="grid gap-2">
            <sa-control
              icon="search"
              [label]="t('fit.meal.addFood')"
              [placeholder]="t('fit.meal.searchPlaceholder')"
              [allow_clear]="true"
              [ngModel]="query()"
              (ngModelChange)="query.set($event ?? '')"
              [ngModelOptions]="{ standalone: true }"
            ></sa-control>

            @if (query().trim()) {
              <ul class="grid gap-1">
                @for (food of results(); track food.id) {
                  <li>
                    <button
                      type="button"
                      class="flex w-full items-center gap-3 rounded-xl border border-edge bg-panel px-3 py-2.5 text-start hover:bg-panel-hover"
                      (click)="addFood(food)"
                    >
                      <sa-icon class="shrink-0 text-brand" icon="plus" [size]="18"></sa-icon>
                      <span class="min-w-0 grow">
                        <span class="block truncate text-sm font-medium text-ink">{{ food.name | localized }}</span>
                        <span class="tnum block text-xs text-ink-secondary">
                          {{ food.values.calories | number: '1.0-0' }} {{ t('fit.units.kcal') }}
                          · {{ t('fit.foods.per', { amount: food.per, unit: t('fit.units.' + food.unit) }) }}
                        </span>
                      </span>
                    </button>
                  </li>
                } @empty {
                  <li class="rounded-xl border border-dashed border-edge px-3 py-3 text-sm text-ink-secondary">
                    {{ t('fit.meal.noFoodFound') }}
                    <button type="button" class="ms-1 font-medium text-brand" (click)="openManual(query())">
                      {{ t('fit.meal.addByHand') }}
                    </button>
                  </li>
                }
              </ul>
            } @else if (recent().length) {
              <div>
                <p class="mb-1.5 text-xs text-ink-secondary">{{ t('fit.meal.recent') }}</p>
                <div class="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                  @for (food of recent(); track food.id) {
                    <button
                      type="button"
                      class="shrink-0 rounded-full border border-edge bg-panel px-3 py-1.5 text-sm text-ink hover:bg-panel-hover"
                      (click)="addFood(food)"
                    >
                      + {{ food.name | localized }}
                    </button>
                  }
                </div>
              </div>
            }
          </div>

          <!-- THE LINES -->
          <section class="grid gap-2" [attr.aria-label]="t('fit.meal.items')">
            @for (item of items(); track item.id) {
              @let m = macrosOf(item);
              <div class="rounded-xl border border-edge bg-panel p-3">
                <div class="flex items-center gap-2">
                  <p class="min-w-0 grow truncate text-sm font-medium text-ink">{{ item.name | localized }}</p>
                  <p class="tnum shrink-0 text-sm font-semibold text-ink">
                    {{ m.calories | number: '1.0-0' }}
                    <span class="text-xs font-normal text-ink-secondary">{{ t('fit.units.kcal') }}</span>
                  </p>
                  <button
                    type="button"
                    class="-me-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-panel-hover hover:text-error-600"
                    [attr.aria-label]="t('common.delete')"
                    (click)="removeItem(item.id)"
                  >
                    <sa-icon icon="delete" [size]="18"></sa-icon>
                  </button>
                </div>
                <div class="mt-2 flex items-center gap-3">
                  <label class="flex w-32 shrink-0 items-center gap-2">
                    <input
                      class="fit-input"
                      type="number"
                      inputmode="decimal"
                      min="0"
                      [value]="item.quantity"
                      [attr.aria-label]="t('fit.meal.quantity')"
                      (input)="setQuantity(item.id, $any($event.target).value)"
                      (change)="leftQuantity(item.id, $any($event.target).value)"
                    />
                    <span class="shrink-0 text-xs text-ink-secondary">{{ t('fit.units.' + item.unit) }}</span>
                  </label>
                  <!-- Each figure unbreakable, so a narrow screen wraps between them, never inside one. -->
                  <p class="tnum flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-secondary">
                    <span class="whitespace-nowrap">{{ t('fit.macros.proteinShort') }} <b class="font-semibold text-ink">{{ m.protein | number: '1.0-1' }}</b></span>
                    <span class="whitespace-nowrap">{{ t('fit.macros.carbsShort') }} <b class="font-semibold text-ink">{{ m.carbs | number: '1.0-1' }}</b></span>
                    <span class="whitespace-nowrap">{{ t('fit.macros.fatShort') }} <b class="font-semibold text-ink">{{ m.fat | number: '1.0-1' }}</b></span>
                  </p>
                </div>
              </div>
            } @empty {
              <p class="rounded-xl border border-dashed border-edge p-4 text-center text-sm text-ink-secondary">
                {{ t('fit.meal.emptyItems') }}
              </p>
            }

            <!-- A FOOD THAT IS NOT IN THE LIST -->
            @if (manualOpen()) {
              <div class="grid gap-3 rounded-xl border border-brand/40 bg-brand-light/40 p-3">
                <sa-control
                  [label]="t('fit.meal.manualName')"
                  [required]="true"
                  [ngModel]="manualName()"
                  (ngModelChange)="manualName.set($event ?? '')"
                  [ngModelOptions]="{ standalone: true }"
                ></sa-control>
                <app-ai-estimate
                  [food]="manualName()"
                  amount="one serving, as described"
                  [hint]="t('fit.ai.describeHint')"
                  (estimated)="applyManualEstimate($event)"
                ></app-ai-estimate>
                <div class="grid grid-cols-4 gap-2">
                  @for (field of manualFields; track field.key) {
                    <label class="grid gap-1 text-center text-xs text-ink-secondary">
                      {{ t(field.labelKey) }}
                      <input
                        class="fit-input"
                        type="number"
                        inputmode="decimal"
                        min="0"
                        [value]="manual()[field.key] ?? ''"
                        (input)="setManual(field.key, $any($event.target).value)"
                      />
                    </label>
                  }
                </div>
                <div class="flex justify-end gap-2">
                  <sa-btn (clicked)="manualOpen.set(false)">{{ t('common.cancel') }}</sa-btn>
                  <sa-btn variant="primary" color="success" icon="plus" [disabled]="!canAddManual()" (clicked)="addManual()">
                    {{ t('fit.meal.addLine') }}
                  </sa-btn>
                </div>
              </div>
            } @else {
              <button type="button" class="justify-self-start text-sm font-medium text-brand" (click)="openManual('')">
                + {{ t('fit.meal.addByHand') }}
              </button>
            }
          </section>

          <!-- WHAT IT ADDS UP TO -->
          @if (items().length) {
            <section class="grid grid-cols-4 gap-2 rounded-xl bg-panel-secondary p-3 text-center">
              <div>
                <p class="tnum text-lg font-bold text-ink">{{ totals().calories | number: '1.0-0' }}</p>
                <p class="text-[11px] text-ink-secondary">{{ t('fit.units.kcal') }}</p>
              </div>
              <div>
                <p class="tnum text-lg font-bold text-ink">{{ totals().protein | number: '1.0-1' }}</p>
                <p class="text-[11px] text-ink-secondary">{{ t('fit.macros.protein') }}</p>
              </div>
              <div>
                <p class="tnum text-lg font-bold text-ink">{{ totals().carbs | number: '1.0-1' }}</p>
                <p class="text-[11px] text-ink-secondary">{{ t('fit.macros.carbs') }}</p>
              </div>
              <div>
                <p class="tnum text-lg font-bold text-ink">{{ totals().fat | number: '1.0-1' }}</p>
                <p class="text-[11px] text-ink-secondary">{{ t('fit.macros.fat') }}</p>
              </div>
            </section>

            <!-- AND WHAT IT DOES TO THE DAY -->
            @for (alert of impact(); track alert.key) {
              <p
                class="flex items-start gap-2 rounded-xl px-3 py-2 text-sm"
                [class]="alert.severity === 'error'
                  ? 'bg-error-50 text-error-700 dark:bg-error-950 dark:text-error-200'
                  : 'bg-warning-50 text-warning-800 dark:bg-warning-950 dark:text-warning-200'"
              >
                <sa-icon class="mt-0.5 shrink-0" [icon]="alert.severity === 'error' ? 'circle-error' : 'triangle-info'" [size]="16"></sa-icon>
                {{
                  t('fit.meal.impact.' + alert.level, {
                    macro: t('fit.macros.' + alert.key),
                    amount: (alert.amount | number: '1.0-0'),
                    unit: t(alert.key === 'calories' ? 'fit.units.kcal' : 'fit.units.gShort'),
                  })
                }}
              </p>
            }
          }

          <sa-control
            type="textarea"
            [rows]="2"
            [label]="t('fit.meal.note')"
            [ngModel]="note()"
            (ngModelChange)="note.set($event ?? '')"
            [ngModelOptions]="{ standalone: true }"
          ></sa-control>
        </div>

        <ng-container modalFooter>
          <sa-btn (clicked)="dialogRef.close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" icon="circle-check" [disabled]="!items().length" (clicked)="save()">
            {{ t('common.save') }}
          </sa-btn>
        </ng-container>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class MealFormModal {
  private readonly data = inject<MealModalData>(DIALOG_DATA);
  protected readonly dialogRef = inject(DialogRef<Meal | undefined>);
  private readonly meals = inject(MealsStore);
  private readonly foods = inject(FoodsStore);
  private readonly profile = inject(ProfileStore);
  private readonly toaster = inject(Toaster);

  private readonly editing = this.data.mealId ? this.meals.byId(this.data.mealId) : undefined;
  protected readonly isNew = !this.editing;
  private readonly date = this.editing?.date ?? this.data.date ?? localDateKey();

  protected readonly mealTypes = MEAL_TYPES;
  protected readonly type = signal<MealType>(this.editing?.type ?? suggestMealType());
  protected readonly items = signal<MealItem[]>(this.editing ? this.editing.items.map((item) => ({ ...item })) : []);
  protected readonly note = signal(this.editing?.note ?? '');
  protected readonly query = signal('');

  protected readonly results = computed(() => searchFoods(this.foods.all(), this.query()).slice(0, MAX_RESULTS));

  /** Foods from the most recent meals, newest first — the ones eaten again. */
  protected readonly recent = computed(() => {
    const seen = new Set<string>();
    const recent: Food[] = [];
    const meals = [...this.meals.all()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const meal of meals) {
      for (const item of meal.items) {
        if (!item.foodId || seen.has(item.foodId)) continue;
        seen.add(item.foodId);
        const food = this.foods.byId(item.foodId);
        if (food) recent.push(food);
        if (recent.length >= MAX_RESULTS) return recent;
      }
    }
    return recent;
  });

  protected readonly totals = computed(() => roundMacros(mealMacros({ items: this.items() })));

  /** The day's limits as they would stand with this meal saved. */
  protected readonly impact = computed(() => {
    const others = this.meals.all().filter((meal) => meal.id !== this.editing?.id);
    const projected = addMacros(dayMacros(others, this.date), mealMacros({ items: this.items() }));
    return dayAlerts(dayStatuses(projected, this.profile.targets())).filter((alert) => alert.severity !== 'info');
  });

  // ── hand-typed line ─────────────────────────────────────────────────────────
  protected readonly manualOpen = signal(false);
  protected readonly manualName = signal('');
  protected readonly manual = signal<Partial<Record<'calories' | 'protein' | 'carbs' | 'fat', number>>>({});
  protected readonly manualFields = [
    { key: 'calories', labelKey: 'fit.units.kcal' },
    { key: 'protein', labelKey: 'fit.macros.proteinShort' },
    { key: 'carbs', labelKey: 'fit.macros.carbsShort' },
    { key: 'fat', labelKey: 'fit.macros.fatShort' },
  ] as const;
  protected readonly canAddManual = computed(
    () => !!this.manualName().trim() && (this.manual().calories ?? 0) > 0,
  );

  protected macrosOf(item: MealItem) {
    return roundMacros(itemMacros(item));
  }

  protected addFood(food: Food): void {
    this.items.update((items) => [
      ...items,
      {
        id: newId(),
        foodId: food.id,
        name: { ...food.name },
        unit: food.unit,
        per: food.per,
        values: { ...food.values },
        quantity: defaultQuantity(food),
      },
    ]);
    this.query.set('');
  }

  /** Recalculates as the quantity is typed — but only on a finished number, see typedNumber. */
  protected setQuantity(id: string, raw: string): void {
    const quantity = typedNumber(raw);
    if (quantity === undefined) return;
    this.items.update((items) => items.map((item) => (item.id === id ? { ...item, quantity } : item)));
  }

  /** A quantity left empty counts as nothing; the line is dropped on save. */
  protected leftQuantity(id: string, raw: string): void {
    if (raw.trim() !== '') return;
    this.items.update((items) => items.map((item) => (item.id === id ? { ...item, quantity: 0 } : item)));
  }

  protected removeItem(id: string): void {
    this.items.update((items) => items.filter((item) => item.id !== id));
  }

  protected openManual(name: string): void {
    this.manualName.set(name.trim());
    this.manual.set({});
    this.manualOpen.set(true);
    this.query.set('');
  }

  /** Gemini's estimate fills the hand-typed line; the user still checks it and taps Add. */
  protected applyManualEstimate(m: Macros): void {
    this.manual.set({ calories: m.calories, protein: m.protein, carbs: m.carbs, fat: m.fat });
  }

  protected setManual(key: 'calories' | 'protein' | 'carbs' | 'fat', raw: string): void {
    // Empty clears the figure; a partial number waits — see typedNumber.
    const value = raw.trim() === '' ? undefined : typedNumber(raw);
    if (raw.trim() !== '' && value === undefined) return;
    this.manual.update((m) => ({ ...m, [key]: value }));
  }

  /** A hand-typed line is a food with one serving: the figures ARE the line. */
  protected addManual(): void {
    if (!this.canAddManual()) return;
    const name = this.manualName().trim();
    const m = this.manual();
    this.items.update((items) => [
      ...items,
      {
        id: newId(),
        foodId: null,
        name: { ar: name, en: name },
        unit: 'piece',
        per: 1,
        values: { calories: m.calories ?? 0, protein: m.protein ?? 0, carbs: m.carbs ?? 0, fat: m.fat ?? 0 },
        quantity: 1,
      },
    ]);
    this.manualOpen.set(false);
  }

  protected save(): void {
    if (!this.items().length) return;
    const input = { date: this.date, type: this.type(), items: this.items(), note: this.note() };
    const saved = this.editing ? this.meals.update(this.editing.id, input) : this.meals.create(input);
    this.toaster.success(this.editing ? 'fit.meal.updated' : 'fit.meal.saved');
    this.dialogRef.close(saved);
  }
}
