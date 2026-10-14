import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space/ui';

import { MacroKey, MacroStatus } from '../core/nutrition/totals';

/** The colour a macro draws in while nothing is wrong. Full class names, so Tailwind sees them. */
const BASE_FILL: Record<MacroKey, string> = {
  calories: 'bg-success-500',
  protein: 'bg-primary-500',
  carbs: 'bg-secondary-500',
  fat: 'bg-warning-400',
};

/**
 * One macro against its target, and what that means in words.
 *
 * The sentence is the point, not the bar: "Limit reached — stop" is what the
 * user needs from a carb figure at 4 pm, and a bar that is merely red would
 * leave them to work it out.
 */
@Component({
  selector: 'app-macro-bar',
  imports: [TranslocoDirective, DecimalPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="grid gap-1.5">
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-sm font-medium text-ink">{{ t('fit.macros.' + status().key) }}</span>
        <span class="tnum text-sm text-ink-secondary">
          <span class="font-semibold text-ink">{{ status().consumed | number: format() }}</span>
          @if (status().target !== null) {
            / {{ status().target | number: '1.0-0' }}
          }
          {{ t(unitKey()) }}
        </span>
      </div>

      <div
        class="h-2.5 overflow-hidden rounded-full bg-panel-active"
        role="progressbar"
        [attr.aria-valuenow]="status().consumed"
        [attr.aria-valuemax]="status().target"
        [attr.aria-label]="t('fit.macros.' + status().key)"
      >
        <div class="h-full rounded-full transition-[width] duration-500 {{ fill() }}" [style.width.%]="width()"></div>
      </div>

      <p class="flex items-center gap-1 text-xs {{ tone() }}">
        @switch (status().level) {
          @case ('met') {
            <sa-icon icon="circle-check" [size]="14"></sa-icon>
            {{ t('fit.status.met') }}
          }
          @case ('short') {
            {{ t('fit.status.short', { amount: (status().remaining | number: '1.0-0'), unit: t(unitKey()) }) }}
          }
          @case ('ok') {
            {{ t('fit.status.left', { amount: (status().remaining | number: '1.0-0'), unit: t(unitKey()) }) }}
          }
          @case ('near') {
            <sa-icon icon="triangle-info" [size]="14"></sa-icon>
            {{ t('fit.status.near', { amount: (status().remaining | number: '1.0-0'), unit: t(unitKey()) }) }}
          }
          @case ('reached') {
            <sa-icon icon="circle-error" [size]="14"></sa-icon>
            {{ t('fit.status.reached') }}
          }
          @case ('over') {
            <sa-icon icon="circle-error" [size]="14"></sa-icon>
            {{ t('fit.status.over', { amount: (status().over | number: '1.0-0'), unit: t(unitKey()) }) }}
          }
          @default {
            {{ t('fit.status.noTarget') }}
          }
        }
      </p>
    </div>
  `,
})
export class MacroBar {
  readonly status = input.required<MacroStatus>();

  protected readonly unitKey = computed(() => (this.status().key === 'calories' ? 'fit.units.kcal' : 'fit.units.gShort'));
  protected readonly format = computed(() => (this.status().key === 'calories' ? '1.0-0' : '1.0-1'));

  protected readonly width = computed(() => Math.min(1, this.status().ratio) * 100);

  protected readonly fill = computed(() => {
    switch (this.status().level) {
      case 'near':
        return 'bg-warning-500';
      case 'reached':
      case 'over':
        return 'bg-error-500';
      default:
        return BASE_FILL[this.status().key];
    }
  });

  protected readonly tone = computed(() => {
    switch (this.status().level) {
      case 'met':
        return 'text-primary-600 dark:text-primary-400';
      case 'near':
        return 'text-warning-700 dark:text-warning-300';
      case 'reached':
      case 'over':
        return 'font-medium text-error-600 dark:text-error-400';
      default:
        return 'text-ink-secondary';
    }
  });
}
