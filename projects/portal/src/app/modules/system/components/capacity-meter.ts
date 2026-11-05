import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { meterTone, percent } from '../system-status';

/** Whole class strings, so Tailwind finds them: the track is a lighter step of the fill's own ramp. */
const TONES = {
  // The lightest step: at -100 an empty meter's track read as a full bar.
  primary: { track: 'bg-primary-50 dark:bg-primary-950', fill: 'bg-primary-500' },
  warning: { track: 'bg-warning-50 dark:bg-warning-950', fill: 'bg-warning-500' },
} as const;

/**
 * How full something is — a disk, the memory, the CPUs' queue. The fill turns
 * to the warning ramp at the server's own line (FULL_WARNING), track and all, so
 * the state reads across the whole bar; the percentage and the figures beside
 * it say the same thing in words.
 */
@Component({
  selector: 'app-capacity-meter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-1.5" data-meter [attr.data-tone]="tone()">
      <div class="flex items-baseline justify-between gap-2 text-sm">
        <span class="text-ink-secondary">{{ label() }}</span>
        <strong class="text-ink">{{ shown() === null ? '—' : shown() + '%' }}</strong>
      </div>
      <div
        class="h-2 overflow-hidden rounded-full"
        [class]="classes().track"
        role="meter"
        aria-valuemin="0"
        aria-valuemax="100"
        [attr.aria-valuenow]="shown()"
        [attr.aria-label]="label()"
      >
        <div class="h-full rounded-full transition-[width] duration-700" [class]="classes().fill" [style.width.%]="shown() ?? 0"></div>
      </div>
      @if (detail()) {
        <span class="text-xs text-ink-muted">{{ detail() }}</span>
      }
    </div>
  `,
})
export class CapacityMeter {
  readonly label = input.required<string>();
  /** 0–1, or null when there is nothing to measure. */
  readonly fraction = input<number | null>(null);
  readonly detail = input('');

  protected readonly shown = computed(() => percent(this.fraction()));
  protected readonly tone = computed(() => meterTone(this.fraction()));
  protected readonly classes = computed(() => TONES[this.tone()]);
}
