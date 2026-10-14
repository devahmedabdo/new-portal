import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Btn, SaControl } from '@space/ui';

import { Food } from '../../core/models';
import { searchFoods } from '../../core/nutrition/foods';
import { FoodsStore } from '../../core/stores/foods.store';
import { Toaster } from '../../shared/toaster';
import { FoodFormModal, FoodModalData } from './food-form-modal';

/** Cards shown before "show more" — the full list is 65+ foods. */
const PAGE = 30;

/**
 * The food list: every food the meal form can add, and what it contains.
 *
 * Built-in foods are read-only — they are the reference table. The user's own
 * are listed first, with edit and delete.
 */
@Component({
  selector: 'app-foods-page',
  imports: [TranslocoDirective, FormsModule, DecimalPipe, LocalizedPipe, Btn, SaControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h1 class="text-xl font-bold text-ink">{{ t('fit.foods.title') }}</h1>
            <p class="text-sm text-ink-secondary">{{ t('fit.foods.count', { count: foods.all().length }) }}</p>
          </div>
          <sa-btn variant="primary" color="success" icon="plus" (clicked)="add()">{{ t('fit.foods.add') }}</sa-btn>
        </div>

        <sa-control
          icon="search"
          [placeholder]="t('fit.foods.search')"
          [allow_clear]="true"
          [ngModel]="query()"
          (ngModelChange)="query.set($event ?? ''); limit.set(page)"
          [ngModelOptions]="{ standalone: true }"
        ></sa-control>

        <ul class="grid gap-2">
          @for (food of visible(); track food.id) {
            <li class="flex items-center gap-3 rounded-2xl border border-edge bg-panel p-3">
              <div class="min-w-0 grow">
                <p class="flex items-center gap-2 text-sm font-medium text-ink">
                  <span class="truncate">{{ food.name | localized }}</span>
                  @if (food.custom) {
                    <span class="shrink-0 rounded-full bg-brand-light px-2 py-0.5 text-[10px] font-medium text-brand">
                      {{ t('fit.foods.mine') }}
                    </span>
                  }
                </p>
                <p class="tnum text-xs text-ink-secondary">
                  {{ t('fit.foods.per', { amount: food.per, unit: t('fit.units.' + food.unit) }) }}:
                  <span class="font-medium text-ink">{{ food.values.calories | number: '1.0-0' }} {{ t('fit.units.kcal') }}</span>
                  · {{ t('fit.macros.proteinShort') }} {{ food.values.protein | number: '1.0-1' }}
                  · {{ t('fit.macros.carbsShort') }} {{ food.values.carbs | number: '1.0-1' }}
                  · {{ t('fit.macros.fatShort') }} {{ food.values.fat | number: '1.0-1' }}
                </p>
              </div>
              @if (food.custom) {
                <sa-btn icon="edit" variant="" [attr.aria-label]="t('common.edit')" (clicked)="edit(food)"></sa-btn>
                <sa-btn icon="delete" variant="" color="error" [attr.aria-label]="t('common.delete')" (clicked)="remove(food)"></sa-btn>
              }
            </li>
          } @empty {
            <li class="grid justify-items-center gap-2 rounded-2xl border border-dashed border-edge p-8 text-center">
              <p class="font-medium text-ink">{{ t('fit.foods.noResults') }}</p>
              <sa-btn icon="plus" (clicked)="add()">{{ t('fit.foods.add') }}</sa-btn>
            </li>
          }
        </ul>

        @if (filtered().length > visible().length) {
          <sa-btn class="justify-self-center" (clicked)="limit.set(limit() + page)">
            {{ t('fit.common.showMore', { count: filtered().length - visible().length }) }}
          </sa-btn>
        }
      </div>
    </ng-container>
  `,
})
export class FoodsPage {
  protected readonly foods = inject(FoodsStore);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);

  protected readonly page = PAGE;
  protected readonly query = signal('');
  protected readonly limit = signal(PAGE);
  protected readonly filtered = computed(() => searchFoods(this.foods.all(), this.query()));
  protected readonly visible = computed(() => this.filtered().slice(0, this.limit()));

  protected add(): void {
    const data: FoodModalData = { value: 'new' };
    this.modals.open(FoodFormModal, { data }, 'top');
  }

  protected edit(food: Food): void {
    const data: FoodModalData = { value: food.id };
    this.modals.open(FoodFormModal, { data }, 'top');
  }

  protected remove(food: Food): void {
    void this.confirm.ask({
      titleKey: 'fit.foods.deleteTitle',
      messageKey: 'fit.foods.deleteMessage',
      color: 'error',
      action: async () => {
        // Meals keep their own copy of the food, so deleting it changes no past day.
        this.foods.remove(food.id);
        this.toaster.deleted('fit.foods.deleted');
      },
    });
  }
}
