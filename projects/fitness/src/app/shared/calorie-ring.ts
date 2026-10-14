import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { MacroStatus } from '../core/nutrition/totals';

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Today's calories as a ring: eaten in the middle, the target under it.
 *
 * Plain SVG rather than a chart library — it is one arc, it has to recolour
 * with the theme through the same tokens as everything else, and it must
 * render offline on the first paint.
 */
@Component({
  selector: 'app-calorie-ring',
  imports: [TranslocoDirective, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="relative mx-auto size-40">
      <svg viewBox="0 0 120 120" class="size-full -rotate-90" role="img" [attr.aria-label]="label()">
        <circle cx="60" cy="60" r="52" fill="none" stroke-width="10" class="stroke-panel-active" />
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke-width="10"
          stroke-linecap="round"
          class="transition-[stroke-dashoffset] duration-700 {{ stroke() }}"
          [attr.stroke-dasharray]="circumference"
          [attr.stroke-dashoffset]="offset()"
        />
      </svg>
      <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span class="tnum text-3xl font-bold leading-none text-ink">{{ status().consumed | number: '1.0-0' }}</span>
        @if (status().target !== null) {
          <span class="tnum mt-1 text-xs text-ink-secondary">/ {{ status().target | number: '1.0-0' }} {{ t('fit.units.kcal') }}</span>
        } @else {
          <span class="mt-1 text-xs text-ink-secondary">{{ t('fit.units.kcal') }}</span>
        }
      </div>
    </div>
  `,
})
export class CalorieRing {
  readonly status = input.required<MacroStatus>();
  /** Already translated; read out instead of the drawing. */
  readonly label = input<string>('');

  protected readonly circumference = CIRCUMFERENCE;
  protected readonly offset = computed(() => CIRCUMFERENCE * (1 - Math.min(1, this.status().ratio)));

  protected readonly stroke = computed(() => {
    switch (this.status().level) {
      case 'near':
        return 'stroke-warning-500';
      case 'reached':
      case 'over':
        return 'stroke-error-500';
      default:
        return 'stroke-success-500';
    }
  });
}
