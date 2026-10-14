import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Btn, Icon, Tab, TabContent, Tabs } from '@space/ui';
import { map } from 'rxjs';

import { addDays, localDateKey, parseDateKey } from '../../core/dates';
import '../../core/locale';
import { Meal, MealType } from '../../core/models';
import { itemMacros, mealMacros, roundMacros } from '../../core/nutrition/totals';
import { DayLogStore } from '../../core/stores/day-log.store';
import { ExerciseLogStore } from '../../core/stores/exercise-log.store';
import { MEAL_TYPES, MealsStore } from '../../core/stores/meals.store';
import { ProfileStore } from '../../core/stores/profile.store';
import { CalorieRing } from '../../shared/calorie-ring';
import { MacroBar } from '../../shared/macro-bar';
import { Toaster } from '../../shared/toaster';
import { WaterBar } from '../../shared/water-bar';
import { MealFormModal, MealModalData } from '../meal/meal-form-modal';
import { DayExercises } from './day-exercises';
import { DayMeasurements } from './day-measurements';
import { ExercisePickerData, ExercisePickerModal } from './exercise-picker-modal';

/**
 * Today: what has been eaten, what it adds up to, and what that means.
 *
 * The alerts come first because they are the answer to the question the app
 * is opened with — "can I still have carbs?" — and the meal list comes last
 * because it is the detail behind that answer. Earlier days are one tap away
 * for the meal that was forgotten last night.
 */
@Component({
  selector: 'app-today-page',
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    LocalizedPipe,
    Btn,
    Icon,
    Tabs,
    Tab,
    TabContent,
    CalorieRing,
    MacroBar,
    WaterBar,
    DayExercises,
    DayMeasurements,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './today-page.html',
})
export class TodayPage {
  private readonly meals = inject(MealsStore);
  private readonly profile = inject(ProfileStore);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);
  protected readonly lang = inject(LangService);
  private readonly exerciseLogs = inject(ExerciseLogStore);
  private readonly dayLogs = inject(DayLogStore);

  /** The open tab — `sa-tabs` keeps it in `?tab_url=`, so it survives a reload and the back button. */
  protected readonly tab = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.get('tab_url') ?? 'meals')), {
    initialValue: 'meals',
  });

  protected readonly today = localDateKey();
  protected readonly date = signal(this.today);
  protected readonly isToday = computed(() => this.date() === this.today);
  protected readonly dateValue = computed(() => parseDateKey(this.date()));

  protected readonly profileComplete = this.profile.complete;
  protected readonly name = computed(() => this.profile.profile().name);
  protected readonly summary = this.meals.summary(() => this.date());
  protected readonly water = this.dayLogs.water(() => this.date());

  /** The day's meals under their type, empty types left out. */
  protected readonly groups = computed(() => {
    const dayMeals = this.meals.forDay(this.date());
    return MEAL_TYPES.map((type) => ({ type, meals: dayMeals.filter((meal) => meal.type === type) })).filter(
      (group) => group.meals.length,
    ) as { type: MealType; meals: Meal[] }[];
  });

  protected readonly groupsCount = computed(() => this.meals.forDay(this.date()).length);
  protected readonly exerciseCount = computed(() => this.exerciseLogs.forDay(this.date()).length);

  protected readonly greetingKey = computed(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'fit.today.morning';
    if (hour < 18) return 'fit.today.afternoon';
    return 'fit.today.evening';
  });

  protected shiftDay(days: number): void {
    const next = addDays(this.date(), days);
    // The future has no meals yet.
    if (next <= this.today) this.date.set(next);
  }

  protected mealTotals(meal: Meal) {
    return roundMacros(mealMacros(meal));
  }

  protected itemCalories(item: Meal['items'][number]): number {
    return Math.round(itemMacros(item).calories);
  }

  /** To the day on screen — last night's forgotten bottle goes on last night. */
  protected addWater(ml: number): void {
    this.dayLogs.addWater(this.date(), ml);
  }

  protected addMeal(): void {
    const data: MealModalData = { date: this.date() };
    this.modals.open(MealFormModal, { data }, 'top');
  }

  protected addExercise(): void {
    const data: ExercisePickerData = { date: this.date() };
    this.modals.open(ExercisePickerModal, { data }, 'top');
  }

  protected editMeal(meal: Meal): void {
    const data: MealModalData = { date: meal.date, mealId: meal.id };
    this.modals.open(MealFormModal, { data }, 'top');
  }

  protected removeMeal(meal: Meal): void {
    void this.confirm.ask({
      titleKey: 'fit.meal.deleteTitle',
      messageKey: 'fit.meal.deleteMessage',
      color: 'error',
      action: async () => {
        this.meals.remove(meal.id);
        this.toaster.deleted('fit.meal.deleted');
      },
    });
  }
}
