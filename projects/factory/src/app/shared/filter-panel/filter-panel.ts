import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Btn, Color, Icon, Tone, TooltipDirective } from '@space/ui';

/**
 * Column counts written out in full, because Tailwind reads class names out of
 * the source text — a built string like `lg:grid-cols-${n}` produces no CSS.
 */
const COLUMNS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-2 lg:grid-cols-3',
  // Three at `lg`, not four: a datepicker's trigger will not go under 15rem,
  // and a quarter of a laptop's content width is narrower than that.
  4: 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
};

/**
 * The panel a report screen is driven from: the fields on one side, the button
 * that runs the thing on the other.
 *
 *   <app-filter-panel [active]="applied()" (reset)="clear()">
 *     <sa-btn panel-actions variant="primary" (clicked)="run()">Run</sa-btn>
 *     <sa-datepicker … />
 *     <sa-select … />
 *   </app-filter-panel>
 *
 * THE ACTION LIVES IN THE HEADER, not in a cell of the field grid. A button
 * dropped into the grid inherits a field's width, wraps onto its own row at the
 * first breakpoint, and sits at whatever height the tallest label left it — the
 * three things that made these screens look unfinished. In the header it is
 * always in the same place, whatever the screen is wide.
 *
 * `active` is how many fields are set to something other than their default. It
 * drives the count beside the title and enables Reset, so a screen that came
 * back empty says whether that is the data or the filters.
 */
@Component({
  selector: 'app-filter-panel',
  imports: [TranslocoPipe, Badge, Btn, Icon, Tone, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="rounded-2xl border border-edge bg-panel">
      <header class="flex items-center gap-3 border-b border-edge p-4">
        <sa-tone
          [color]="color()"
          classes="flex size-9 shrink-0 items-center justify-center rounded-xl"
        >
          <sa-icon [icon]="icon()" [size]="20"></sa-icon>
        </sa-tone>

        <div class="min-w-0 grow">
          <div class="flex items-center gap-2">
            <span class="truncate text-sm font-medium text-ink">
              {{ title() || ('table.filters' | transloco) }}
            </span>

            <!-- Nothing at all when no filter is set: a "0" reads as a count
                 of results, which is the one thing it is not. -->
            @if (active() > 0) {
              <sa-badge color="primary" [full_rounded]="true">{{ active() }}</sa-badge>
            }
          </div>

          @if (description()) {
            <p class="mt-0.5 text-xs text-ink-secondary">{{ description() }}</p>
          }
        </div>

        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <ng-content select="[panel-actions]"></ng-content>

          @if (resettable()) {
            <sa-btn
              icon="filter-remove"
              [disabled]="active() === 0"
              [saTooltip]="'table.resetFilters' | transloco"
              [attr.aria-label]="'table.resetFilters' | transloco"
              (clicked)="reset.emit()"
            ></sa-btn>
          }
        </div>
      </header>

      <div class="p-4">
        <div class="grid items-start gap-4 {{ grid() }}">
          <ng-content></ng-content>
        </div>

        <!-- Presets, hints, a second row of switches — anything that belongs
             with the fields but is not one. -->
        <div class="mt-3 empty:hidden">
          <ng-content select="[panel-footer]"></ng-content>
        </div>
      </div>
    </section>
  `,
})
export class FilterPanel {
  readonly icon = input<string>('filter');
  /** Defaults to the shared "Filters" label. */
  readonly title = input<string>('');
  readonly description = input<string>('');
  readonly color = input<Color>('primary');
  readonly columns = input<1 | 2 | 3 | 4>(4);
  /** Fields set to something other than their default. Drives the count and Reset. */
  readonly active = input<number>(0);
  readonly resettable = input<boolean>(true);

  readonly reset = output<void>();

  protected readonly grid = computed(() => COLUMNS[this.columns()] ?? COLUMNS[4]);
}
