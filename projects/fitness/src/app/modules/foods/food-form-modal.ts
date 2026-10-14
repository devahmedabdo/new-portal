import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select } from '@space/ui';
import { Observable, of } from 'rxjs';

import { Food, FoodUnit, Macros } from '../../core/models';
import { FoodsStore } from '../../core/stores/foods.store';
import { AiEstimate } from '../../shared/ai-estimate';

export interface FoodModalData {
  /** `'new'`, or the id of a custom food. */
  value: string;
}

export const FOOD_UNITS: readonly FoodUnit[] = ['g', 'ml', 'piece', 'loaf', 'slice', 'tbsp', 'scoop'];

/** Weighed foods are described per 100, counted ones per 1. */
export const defaultPer = (unit: FoodUnit): number => (unit === 'g' || unit === 'ml' ? 100 : 1);

/** How a unit reads in the question put to the model. */
const UNIT_WORDS: Record<FoodUnit, string> = {
  g: 'grams',
  ml: 'ml',
  piece: 'piece',
  loaf: 'loaf',
  slice: 'slice',
  tbsp: 'tablespoon',
  scoop: 'scoop',
};

interface FoodFormValue {
  id: string | null;
  name: string;
  unit: FoodUnit;
  per: number;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

/**
 * Add or edit one of the user's own foods. Saving is synchronous —
 * `localStorage` — so `submit` is `of()`.
 *
 * The AI button fills the four values for the name and the amount on screen
 * ("100 grams", "1 piece"); the user still reviews them and saves.
 */
@Component({
  selector: 'app-food-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option, AiEstimate],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('fit.foods.add') : t('fit.foods.edit')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid grid-cols-2 gap-4">
          <sa-control formControlName="name" class="col-span-2" [required]="true" [label]="t('fit.foods.name')"></sa-control>

          <sa-select formControlName="unit" [required]="true" [can_clear]="false" [label]="t('fit.foods.unit')">
            @for (unit of units; track unit) {
              <sa-option [value]="unit" [label]="t('fit.units.' + unit)"></sa-option>
            }
          </sa-select>

          <sa-control formControlName="per" type="number" [min]="0" [required]="true" [label]="t('fit.foods.perAmount')"></sa-control>

          <p class="col-span-2 -mt-2 text-xs text-ink-secondary">{{ t('fit.foods.valuesHint') }}</p>

          <app-ai-estimate
            class="col-span-2"
            [food]="aiFood()"
            [amount]="aiAmount()"
            [hint]="t('fit.ai.foodHint')"
            (estimated)="applyEstimate($event)"
          ></app-ai-estimate>

          <sa-control formControlName="calories" type="number" [min]="0" [required]="true" [label]="t('fit.macros.calories')"></sa-control>
          <sa-control formControlName="protein" type="number" [min]="0" [label]="t('fit.macros.protein')"></sa-control>
          <sa-control formControlName="carbs" type="number" [min]="0" [label]="t('fit.macros.carbs')"></sa-control>
          <sa-control formControlName="fat" type="number" [min]="0" [label]="t('fit.macros.fat')"></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<Food | null, Food>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<string | null>(null),
          name: fb.control('', Validators.required),
          unit: fb.control<FoodUnit>('g', Validators.required),
          per: fb.control<number>(100, [Validators.required, Validators.min(0.01)]),
          calories: fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
          protein: fb.control<number | null>(null, Validators.min(0)),
          carbs: fb.control<number | null>(null, Validators.min(0)),
          fat: fb.control<number | null>(null, Validators.min(0)),
        });
      },
      load: () => {
        const { value } = inject<FoodModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);
        return of(inject(FoodsStore).byId(value) ?? null);
      },
      toForm: (food) =>
        food
          ? {
              id: food.id,
              name: food.name.ar || food.name.en,
              unit: food.unit,
              per: food.per,
              calories: food.values.calories,
              protein: food.values.protein,
              carbs: food.values.carbs,
              fat: food.values.fat,
            }
          : { id: null, name: '', unit: 'g', per: 100, calories: null, protein: null, carbs: null, fat: null },
      submit: (value): Observable<Food> => {
        const form = value as FoodFormValue;
        const store = inject(FoodsStore);
        const input = {
          name: form.name,
          unit: form.unit,
          per: Number(form.per) || defaultPer(form.unit),
          values: {
            calories: Number(form.calories) || 0,
            protein: Number(form.protein) || 0,
            carbs: Number(form.carbs) || 0,
            fat: Number(form.fat) || 0,
          },
        };
        const saved = form.id ? store.update(form.id, input) : store.create(input);
        return of(saved!);
      },
      successToastKey: 'fit.foods.saved',
      embedded: true,
    }),
  ],
})
export class FoodFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<Food | null, Food>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<FoodModalData>(DIALOG_DATA).value === 'new';
  protected readonly units = FOOD_UNITS;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** What the AI is asked about: the name, and the amount the values are for. */
  protected readonly aiFood = computed(() => String((this.value() as Partial<FoodFormValue>).name ?? ''));
  protected readonly aiAmount = computed(() => {
    const { unit = 'g', per } = this.value() as Partial<FoodFormValue>;
    return `${Number(per) || defaultPer(unit)} ${UNIT_WORDS[unit]}`;
  });

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((food) => this.dialogRef.close(food));

    // A new unit brings its usual amount: grams per 100, eggs per 1.
    this.form.controls['unit'].valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((unit) => {
      if (unit) this.form.controls['per'].setValue(defaultPer(unit as FoodUnit));
    });
  }

  protected applyEstimate(values: Macros): void {
    this.form.patchValue(values);
    this.form.markAsDirty();
  }
}
