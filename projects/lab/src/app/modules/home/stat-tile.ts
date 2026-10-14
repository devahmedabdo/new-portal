import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space/ui';
import type { EChartsCoreOption } from 'echarts/core';

import { EChart } from '../../shared/echart/echart';
import { tint } from './dashboard-charts';

/**
 * One headline figure for the window: its value, how it moved against the
 * window before, and its trend.
 *
 * The change is an arrow and an UNSIGNED percentage — "▲ 12%" — rather than
 * "+12%": a leading sign is a neutral character the bidi algorithm moves to
 * the far side of the number in Arabic. Its colour says whether the move is
 * good, which depends on the figure (more visits is good; more expenses is
 * not), and the arrow says the direction, so colour is never alone.
 *
 * The trend is an ECharts sparkline (`sparklineOptions`), the same library as
 * every chart on the page: the figure's own line over a faint wash, the latest
 * point marked, and each day's value and date on hover.
 */
@Component({
  selector: 'app-stat-tile',
  imports: [TranslocoDirective, Icon, EChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="flex h-full flex-col rounded-2xl border border-edge bg-panel p-4">
      <div class="flex items-center gap-3">
        <span class="flex size-9 shrink-0 items-center justify-center rounded-xl"
          [style.background]="chip()" [style.color]="accent()">
          <sa-icon [icon]="icon()" [size]="18"></sa-icon>
        </span>
        <span class="min-w-0 grow truncate text-sm text-ink-secondary">{{ label() }}</span>
        @if (delta(); as d) {
          <span class="flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold" [class]="d.tone"
            [attr.title]="t('lis.home.dash.vsPrevious')">
            <sa-icon [icon]="d.icon" [size]="13"></sa-icon>
            {{ d.percent }}
          </span>
        }
      </div>

      <span class="mt-3 text-[1.65rem] font-semibold leading-none text-ink">{{ value() }}</span>
      <span class="mt-1 min-h-4 text-xs text-ink-muted">
        @if (delta()) {
          {{ t('lis.home.dash.vsPrevious') }}
        } @else if (note()) {
          {{ note() }}
        }
      </span>

      @if (chart(); as options) {
        <app-echart class="-mx-1 mt-auto pt-3" [options]="options" [height]="52" data-tile-chart></app-echart>
      }
    </div>
  `,
})
export class StatTile {
  readonly label = input.required<string>();
  /** Already formatted. */
  readonly value = input.required<string>();
  readonly icon = input('statics');
  /** Ratio against the previous window (0.25 = +25%); null or absent: no delta. */
  readonly change = input<number | null | undefined>(null);
  readonly goodWhenUp = input(true);
  /** The trend, as `sparklineOptions` builds it; null draws none. */
  readonly chart = input<EChartsCoreOption | null | undefined>(null);
  /** Said instead of a delta — "all branches" on a figure that cannot be narrowed. */
  readonly note = input<string | null>(null);
  /** The figure's own categorical colour — the same one its series wears in the charts. */
  readonly accent = input('#2a78d6');

  protected readonly chip = computed(() => tint(this.accent(), 0.12));

  protected readonly delta = computed(() => {
    const change = this.change();
    if (change === null || change === undefined) return null;
    const up = change > 0;
    const good = change === 0 ? null : up === this.goodWhenUp();
    return {
      icon: up ? 'trending-up' : 'trending-down',
      // Multiplied first, so an exact half rounds the right way.
      percent: `${Math.round(Math.abs(change * 1000)) / 10}%`,
      tone:
        good === null
          ? 'bg-panel-secondary text-ink-secondary'
          : good
            ? 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300'
            : 'bg-error-50 text-error-700 dark:bg-error-950 dark:text-error-300',
    };
  });
}
