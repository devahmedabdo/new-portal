import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space/ui';

import { WATER_STEPS_ML, WaterStatus } from '../core/nutrition/water';

/**
 * The day's water against its target, with the buttons that log it.
 *
 * Laid out like a macro bar so it reads as one more line of the same chart,
 * but it carries its own buttons: water is drunk a glass at a time all day,
 * and a form for each glass would not be used. Figures are in litres, the
 * buttons in millilitres — how a bottle and a glass are each labelled.
 *
 * Tailwind's `sky`, not a theme token: water has to read as blue, and the
 * theme has no blue family — its `info` is grey and `primary` follows the
 * chosen accent.
 */
@Component({
  selector: 'app-water-bar',
  imports: [TranslocoDirective, DecimalPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="grid gap-1.5">
      <div class="flex items-baseline justify-between gap-2">
        <span class="flex items-center gap-1.5 text-sm font-medium text-ink">
          <sa-icon class="text-sky-500" icon="water" [size]="16"></sa-icon>
          {{ t('fit.water.title') }}
        </span>
        <span class="tnum text-sm text-ink-secondary">
          <span class="font-semibold text-ink">{{ status().consumed / 1000 | number: '1.0-2' }}</span>
          @if (status().target; as target) {
            / {{ target / 1000 | number: '1.0-2' }}
          }
          {{ t('fit.units.l') }}
        </span>
      </div>

      <div
        class="h-2.5 overflow-hidden rounded-full bg-panel-active"
        role="progressbar"
        [attr.aria-valuenow]="status().consumed"
        [attr.aria-valuemax]="status().target"
        [attr.aria-label]="t('fit.water.title')"
      >
        <div class="h-full rounded-full bg-sky-500 transition-[width] duration-500" [style.width.%]="width()"></div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p class="flex items-center gap-1 text-xs {{ tone() }}">
          @switch (status().level) {
            @case ('met') {
              <sa-icon icon="circle-check" [size]="14"></sa-icon>
              {{ t('fit.status.met') }}
            }
            @case ('short') {
              {{ t('fit.status.short', { amount: (status().remaining / 1000 | number: '1.0-2'), unit: t('fit.units.l') }) }}
            }
            @default {
              {{ t('fit.water.noTarget') }}
            }
          }
        </p>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-panel-hover hover:text-error-600 disabled:opacity-40"
            [disabled]="!status().consumed"
            [attr.aria-label]="t('fit.water.remove', { amount: steps[0] })"
            (click)="add.emit(-steps[0])"
          >
            <sa-icon icon="circle-minus" [size]="18"></sa-icon>
          </button>
          @for (amount of steps; track amount) {
            <button
              type="button"
              class="tnum flex h-8 items-center gap-1 rounded-full bg-sky-50 px-3 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950 dark:text-sky-200 dark:hover:bg-sky-900"
              [attr.aria-label]="t('fit.water.add', { amount })"
              (click)="add.emit(amount)"
            >
              <sa-icon icon="plus" [size]="14"></sa-icon>
              {{ amount }} {{ t('fit.units.ml') }}
            </button>
          }
        </div>
      </div>
    </div>
  `,
})
export class WaterBar {
  readonly status = input.required<WaterStatus>();
  /** ml to add; negative takes a glass back. */
  readonly add = output<number>();

  protected readonly steps = WATER_STEPS_ML;
  protected readonly width = computed(() => Math.min(1, this.status().ratio) * 100);
  protected readonly tone = computed(() =>
    this.status().level === 'met' ? 'text-sky-600 dark:text-sky-400' : 'text-ink-secondary',
  );
}
