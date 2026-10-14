import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Color, Icon, Tone } from '@space/ui';

import { MoneyPipe } from './money.pipe';

/**
 * One number, named.
 *
 * The old accounts screen drew its four figures as bare `<span>`s in a grid
 * with a `marker` class doing the colouring, and the value sat BELOW its label
 * in source order (reversed back with `flex-col-reverse`), so a screen reader
 * read every tile backwards. Here the value leads, the label names it, and the
 * hint carries the one sentence of explanation these numbers always need.
 */
@Component({
  selector: 'app-stat-tile',
  imports: [Icon, Tone, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="flex h-full items-start gap-3 rounded-2xl border border-edge bg-panel p-4">
      @if (icon()) {
        <sa-tone
          [color]="color()"
          classes="flex size-10 shrink-0 items-center justify-center rounded-xl"
        >
          <sa-icon [icon]="icon()" [size]="20"></sa-icon>
        </sa-tone>
      }

      <div class="min-w-0">
        <p class="tnum text-xl font-bold text-ink">
          {{ money() ? (value() | money) : value() }}
          @if (money()) {
            <span class="text-xs font-normal text-ink-secondary">{{ currency() }}</span>
          }
        </p>
        <p class="truncate text-sm text-ink-secondary">{{ label() }}</p>
        @if (hint()) {
          <p class="mt-0.5 text-[11px] text-ink-muted">{{ hint() }}</p>
        }
      </div>
    </div>
  `,
})
export class StatTile {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly hint = input<string>('');
  readonly icon = input<string>('');
  readonly color = input<Color>('primary');
  /** Off for counts — a number of patients is not a sum of money. */
  readonly money = input<boolean>(true);
  readonly currency = input<string>('');
}
