import { formatNumber } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import {
  areaPath,
  axisIndexes,
  indexAt,
  lastLoggedIndex,
  niceScale,
  Pt,
  runsOf,
  smoothPath,
  xAt,
  yAt,
} from './chart-geometry';

/** A colour scale of the theme — the chart reads its CSS variable, so it follows dark mode and the skin. */
export type ChartTone = 'success' | 'primary' | 'secondary' | 'warning' | 'error' | 'info';

export interface LineSeries {
  key: string;
  label: string;
  tone: ChartTone;
  /** One per point, oldest first. `null` is a day with nothing logged: a gap, not a zero. */
  values: readonly (number | null)[];
}

export interface ChartTarget {
  value: number;
  label: string;
  /**
   * A limit (calories, carbs, fat) tints the band above it as the zone to
   * stay out of and marks the days that went into it; a goal (protein) tints
   * the same band as the one to reach.
   */
  kind: 'limit' | 'goal';
}

export interface ChartLabel {
  /** Under the axis: "21", "Sep 21". */
  short: string;
  /** Above the chart when the point is focused: "Sunday 21 September". */
  long: string;
}

const COLOR: Readonly<Record<ChartTone, string>> = {
  success: 'var(--color-success-500)',
  primary: 'var(--color-primary-500)',
  // The 500 yellow all but disappears as a thin line on a white card.
  secondary: 'var(--color-secondary-600)',
  warning: 'var(--color-warning-500)',
  error: 'var(--color-error-500)',
  info: 'var(--color-info-500)',
};

/** The CSS colour of a tone, for anything drawn beside a chart in the same colours. */
export const chartColor = (tone: ChartTone): string => COLOR[tone];

/** Up to this many logged points, every one gets a dot; past it the dots would merge into the line. */
const DOTS_UP_TO = 14;

const connect = (a: Pt, b: Pt) => `M${a.x},${a.y}L${b.x},${b.y}`;

/**
 * A line chart drawn in plain SVG — no library.
 *
 * Why hand-drawn: the reports page needs four of these offline on a phone,
 * and what makes them readable is specific — a target line with its zone,
 * gaps for days nothing was logged, a finger scrubbing along the line — which
 * is less code to draw than to configure out of a charting library's
 * defaults, and none of the bundle.
 *
 * How it reads: the figure at the top is the FOCUSED point, the newest one
 * with data until a finger (or the mouse, or the arrow keys) moves along the
 * line — the way a stock app works. There is no floating tooltip to clip off
 * the edge of a phone.
 *
 * The SVG layers stretch to the box and the HTML layers (dots, labels,
 * crosshair) sit at the same percentages — see `chart-geometry.ts` — so the
 * chart fits any width without measuring itself. The plot is `dir="ltr"` in
 * both languages: time runs left to right, as on every chart the user has
 * seen, and the axis figures are Latin like the rest of the app's numbers.
 */
@Component({
  selector: 'app-line-chart',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  styles: `
    .lc-draw {
      animation: lc-draw 1s cubic-bezier(0.65, 0, 0.35, 1) backwards;
    }
    .lc-rise {
      animation: lc-rise 1s ease-out backwards;
    }
    .lc-pop {
      animation: lc-pop 0.35s ease-out backwards;
    }
    @keyframes lc-draw {
      from {
        clip-path: inset(-20% 100% -20% -2%);
      }
      to {
        clip-path: inset(-20% -2% -20% -2%);
      }
    }
    @keyframes lc-rise {
      from {
        opacity: 0;
        transform: translateY(10%);
      }
    }
    @keyframes lc-pop {
      from {
        opacity: 0;
        scale: 0.2;
      }
    }
  `,
  template: `
    <div *transloco="let t" class="grid gap-3">
      <!-- THE FOCUSED POINT -->
      <div class="flex min-h-12 flex-wrap items-end gap-x-3 gap-y-2" aria-live="polite">
        @if (readout().single; as s) {
          <p class="tnum flex items-baseline gap-1 text-3xl font-extrabold leading-none tracking-tight text-ink">
            @if (s.value !== null) {
              {{ format(s.value) }}
              <span class="text-sm font-medium tracking-normal text-ink-secondary">{{ unit() }}</span>
            } @else {
              <span class="text-base font-semibold tracking-normal text-ink-muted">{{ gapLabel() || t('fit.report.chart.noLog') }}</span>
            }
          </p>
        } @else {
          <div class="flex flex-wrap gap-1.5">
            @for (item of readout().items; track item.key) {
              <span class="inline-flex items-center gap-1.5 rounded-full bg-panel-secondary px-2.5 py-1 text-xs">
                <span class="size-2 rounded-full" [style.background]="item.color"></span>
                <span class="text-ink-secondary">{{ item.label }}</span>
                <b class="tnum font-bold text-ink">{{ item.value === null ? '—' : format(item.value) }}</b>
              </span>
            }
          </div>
        }
        <div class="ms-auto grid justify-items-end gap-0.5 text-end">
          <p class="text-xs font-medium text-ink-secondary">{{ readout().label }}</p>
          @if (readout().verdict; as v) {
            <p
              class="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              [class]="
                v.tone === 'bad'
                  ? 'bg-error-50 text-error-700 dark:bg-error-950 dark:text-error-300'
                  : v.tone === 'warn'
                    ? 'bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-300'
                    : 'bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300'
              "
            >
              {{ t('fit.report.chart.' + v.key, { amount: v.amount, unit: unit() }) }}
            </p>
          }
        </div>
      </div>

      <!-- THE PLOT -->
      @if (geo(); as g) {
        <div dir="ltr" class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <div class="relative w-8" [style.height.px]="height()" aria-hidden="true">
            @for (tick of g.ticks; track tick.value) {
              <span class="tnum absolute end-0 -translate-y-1/2 text-[10px] leading-none text-ink-muted" [style.top.%]="tick.y">
                {{ tick.text }}
              </span>
            }
          </div>

          <div
            class="relative cursor-crosshair touch-pan-y rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
            [style.height.px]="height()"
            role="slider"
            tabindex="0"
            [attr.aria-label]="ariaLabel()"
            aria-valuemin="0"
            [attr.aria-valuemax]="g.count - 1"
            [attr.aria-valuenow]="focus()"
            [attr.aria-valuetext]="readout().text"
            (pointerdown)="scrub($event, plot)"
            (pointermove)="scrub($event, plot)"
            (pointerleave)="leave($event)"
            (keydown)="step($event)"
            #plot
          >
            <!-- Gridlines. -->
            @for (tick of g.ticks; track tick.value) {
              <div class="pointer-events-none absolute inset-x-0 border-t border-dashed border-edge/70" [style.top.%]="tick.y"></div>
            }

            <!-- The target: a zone above it, and the line itself. -->
            @if (g.target; as target) {
              <div
                class="pointer-events-none absolute inset-x-0 top-0 rounded-t-lg"
                [style.height.%]="target.y"
                [style.background]="target.zone"
              ></div>
              <div
                class="pointer-events-none absolute inset-x-0 border-t-2 border-dashed"
                [style.top.%]="target.y"
                [style.border-color]="target.color"
              ></div>
              <span
                class="pointer-events-none absolute end-1 z-10 -translate-y-[calc(100%+3px)] rounded-full px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                [style.top.%]="target.y"
                [style.background]="target.color"
              >
                {{ target.text }}
              </span>
            }

            <!-- Re-created whenever the data changes, so every range draws itself in. -->
            @for (frame of [g]; track frame) {
              @for (line of frame.lines; track line.key; let i = $index) {
                @if (line.area) {
                  <svg
                    class="lc-rise pointer-events-none absolute inset-0 size-full overflow-visible"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    [style]="line.mask"
                    [style.animation-delay.ms]="i * 140"
                  >
                    <path [attr.d]="line.area" [style.fill]="line.color" [attr.fill-opacity]="frame.lines.length > 1 ? 0.14 : 0.3" />
                  </svg>
                }
                <svg
                  class="lc-draw pointer-events-none absolute inset-0 size-full overflow-visible"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  [style.filter]="line.glow"
                  [style.animation-delay.ms]="i * 140"
                >
                  @if (line.gaps) {
                    <!-- Across the days nothing was logged: the trend, faintly, without claiming a value. -->
                    <path
                      [attr.d]="line.gaps"
                      fill="none"
                      [style.stroke]="line.color"
                      stroke-width="1.5"
                      stroke-dasharray="1 6"
                      stroke-linecap="round"
                      opacity="0.5"
                      vector-effect="non-scaling-stroke"
                    />
                  }
                  <path
                    [attr.d]="line.line"
                    fill="none"
                    [style.stroke]="line.color"
                    stroke-width="3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    vector-effect="non-scaling-stroke"
                  />
                </svg>
                @for (dot of line.dots; track dot.i) {
                  <span
                    class="lc-pop pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel"
                    [class]="dot.over ? 'size-3' : 'size-2.5'"
                    [style.left.%]="dot.x"
                    [style.top.%]="dot.y"
                    [style.background]="dot.over ? overColor : line.color"
                    [style.animation-delay.ms]="600 + dot.order * 25"
                  ></span>
                }
              }
            }

            <!-- The focused point. -->
            @if (cursor(); as c) {
              <div
                class="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-linear-to-b from-transparent via-ink/25 to-ink/10"
                [style.left.%]="c.x"
              ></div>
              @for (point of c.points; track point.key) {
                <span class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2" [style.left.%]="c.x" [style.top.%]="point.y">
                  @if (c.latest) {
                    <span class="absolute inset-0 animate-ping rounded-full opacity-50" [style.background]="point.color"></span>
                  }
                  <span class="relative block size-4 rounded-full border-[3px] border-panel shadow-md" [style.background]="point.color"></span>
                </span>
              }
            }
          </div>

          <!-- The dates. -->
          <div></div>
          <div class="relative h-5" aria-hidden="true">
            @for (a of g.axis; track a.i) {
              <span
                class="tnum absolute top-1.5 whitespace-nowrap text-[10px] leading-none transition-colors"
                [class]="(a.i === focus() ? 'font-bold text-ink ' : 'text-ink-muted ') + a.shift"
                [style.left.%]="a.x"
              >
                {{ a.text }}
              </span>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class LineChart {
  readonly series = input.required<readonly LineSeries[]>();
  /** One per point. */
  readonly labels = input.required<readonly ChartLabel[]>();
  readonly target = input<ChartTarget | null>(null);
  /** Printed after the figures: "kcal", "g", "kg". */
  readonly unit = input<string>('');
  /** DecimalPipe digits: '1.0-0' for calories, '1.0-1' for grams and kilograms. */
  readonly digits = input<string>('1.0-0');
  /** Start the scale at zero — amounts yes, a body weight no. */
  readonly zero = input<boolean>(true);
  /** The smallest range the scale shows, in the series' unit — keeps a 0.1 kg wobble from filling the chart. */
  readonly minSpan = input<number>(0);
  /**
   * Draw one line straight through the gaps. Right for a body weight, which
   * exists on the days it was not measured, and for training sessions, where
   * the rest days between them are not a value; wrong for meals, where a
   * blank day is unknown and gets a faint dotted bridge instead.
   */
  readonly bridge = input<boolean>(false);
  /** What a focused gap reads as — "Rest day", "No weigh-in"; "Nothing logged" by default. */
  readonly gapLabel = input<string>('');
  readonly height = input<number>(176);
  readonly ariaLabel = input<string>('');

  protected readonly overColor = COLOR.error;

  protected format(value: number): string {
    return formatNumber(value, 'en-US', this.digits());
  }

  private readonly count = computed(() => this.labels().length);

  /** Where the chart opens: the newest point anything was logged on. */
  private readonly latest = computed(() => {
    const last = lastLoggedIndex(this.series());
    return last < 0 ? this.count() - 1 : last;
  });

  /** Follows the finger; back to the newest point whenever the data changes. */
  protected readonly focus = linkedSignal(() => this.latest());

  protected readonly geo = computed(() => {
    const series = this.series();
    const count = this.count();
    if (!count) return null;
    const target = this.target();
    const labels = this.labels();

    const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
    if (target) values.push(target.value);
    const scale = niceScale(values, this.zero(), 4, this.minSpan());
    const single = series.length === 1;
    const limit = single && target?.kind === 'limit' ? target.value : null;

    const lines = series.map((s) => {
      const runs = runsOf(s.values, scale, this.bridge());
      const logged = runs.reduce((sum, run) => sum + run.pts.length, 0);
      const drawn = runs.filter((run) => run.pts.length > 1);
      const color = COLOR[s.tone];
      const top = Math.min(100, ...runs.flatMap((run) => run.pts.map((pt) => pt.y)));
      const fade = `linear-gradient(to bottom, #000 ${top.toFixed(1)}%, transparent 100%)`;

      let order = 0;
      const dots = runs.flatMap((run) =>
        run.indexes.flatMap((i, k) => {
          const value = s.values[i] as number;
          const over = limit !== null && value > limit;
          // A lone point has no line through it, so it is always a dot.
          if (!over && run.pts.length > 1 && logged > DOTS_UP_TO) return [];
          return [{ i, x: run.pts[k].x, y: run.pts[k].y, over, order: order++ }];
        }),
      );

      return {
        key: s.key,
        color,
        line: drawn.map((run) => smoothPath(run.pts)).join(''),
        area: drawn.map((run) => areaPath(run.pts)).join(''),
        gaps: runs
          .slice(1)
          .map((run, k) => connect(runs[k].pts[runs[k].pts.length - 1], run.pts[0]))
          .join(''),
        mask: { 'mask-image': fade, '-webkit-mask-image': fade },
        glow: `drop-shadow(0 6px 6px color-mix(in srgb, ${color} 35%, transparent))`,
        dots,
      };
    });

    let targetView: { y: number; color: string; zone: string; text: string } | null = null;
    if (target) {
      const color = target.kind === 'limit' ? COLOR.error : COLOR.primary;
      targetView = {
        y: yAt(target.value, scale),
        color,
        zone: `linear-gradient(to bottom, color-mix(in srgb, ${color} 4%, transparent), color-mix(in srgb, ${color} 12%, transparent))`,
        text: `${target.label} ${this.format(target.value)}`,
      };
    }

    return {
      count,
      scale,
      lines,
      target: targetView,
      ticks: scale.ticks.map((value) => ({ value, y: yAt(value, scale), text: this.tick(value, scale.decimals) })),
      axis: axisIndexes(count).map((i) => ({
        i,
        x: xAt(i, count),
        text: labels[i]?.short ?? '',
        // The first and last labels hang inwards from their point rather than off the card.
        shift: count > 1 && i === 0 ? '' : count > 1 && i === count - 1 ? '-translate-x-full' : '-translate-x-1/2',
      })),
    };
  });

  protected readonly cursor = computed(() => {
    const g = this.geo();
    const i = this.focus();
    if (!g || i < 0) return null;
    const points = this.series().flatMap((s) => {
      const value = s.values[i];
      return value === null || value === undefined ? [] : [{ key: s.key, y: yAt(value, g.scale), color: COLOR[s.tone] }];
    });
    return { x: xAt(i, g.count), points, latest: i === this.latest() };
  });

  protected readonly readout = computed(() => {
    const i = this.focus();
    const target = this.target();
    const items = this.series().map((s) => ({ key: s.key, label: s.label, color: COLOR[s.tone], value: s.values[i] ?? null }));
    const single = items.length === 1 ? items[0] : null;
    const label = this.labels()[i]?.long ?? '';

    let verdict: { key: string; amount: string; tone: 'good' | 'warn' | 'bad' } | null = null;
    if (single && single.value !== null && target) {
      const diff = single.value - target.value;
      const amount = this.format(Math.abs(diff));
      if (amount === this.format(0)) verdict = { key: 'onTarget', amount, tone: 'good' };
      else if (target.kind === 'limit') verdict = diff > 0 ? { key: 'overLimit', amount, tone: 'bad' } : { key: 'underLimit', amount, tone: 'good' };
      else verdict = diff > 0 ? { key: 'goalMet', amount, tone: 'good' } : { key: 'goalShort', amount, tone: 'warn' };
    }

    const text = items.map((item) => `${item.label} ${item.value === null ? '—' : `${this.format(item.value)} ${this.unit()}`}`).join('، ');
    return { label, items, single, verdict, text: `${label}: ${text}` };
  });

  /** Gridline figures stay short (2,500 → 2.5k) but never so short that two gridlines print the same one. */
  private tick(value: number, decimals: number): string {
    if (Math.abs(value) >= 10000) return `${formatNumber(value / 1000, 'en-US', '1.0-0')}k`;
    if (Math.abs(value) >= 1000) return `${formatNumber(value / 1000, 'en-US', '1.0-1')}k`;
    return formatNumber(value, 'en-US', `1.0-${decimals}`);
  }

  protected scrub(event: PointerEvent, plot: HTMLElement): void {
    // A mouse moving over the chart scrubs; a finger only while it is down.
    if (event.pointerType !== 'mouse' && event.type === 'pointermove' && !event.buttons) return;
    const rect = plot.getBoundingClientRect();
    if (!rect.width) return;
    this.focus.set(indexAt((event.clientX - rect.left) / rect.width, this.count()));
  }

  /** The mouse leaving puts the newest point back; a finger's pick stays, to be read after lifting it. */
  protected leave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.focus.set(this.latest());
  }

  protected step(event: KeyboardEvent): void {
    const last = this.count() - 1;
    const next: Record<string, number> = {
      ArrowLeft: this.focus() - 1,
      ArrowRight: this.focus() + 1,
      Home: 0,
      End: last,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    this.focus.set(Math.min(last, Math.max(0, next[event.key])));
  }
}
