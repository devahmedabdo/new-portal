import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const WIDTH = 240;
const HEIGHT = 56;
const PAD = 4;

/**
 * A trend line, nothing more: no axes, no labels, one colour.
 *
 * Plain SVG — the weight card needs the SHAPE of the last month, and a chart
 * library for one polyline would be most of this app's bundle.
 */
@Component({
  selector: 'app-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (points(); as p) {
      <svg [attr.viewBox]="viewBox" class="h-14 w-full overflow-visible" preserveAspectRatio="none" role="img" [attr.aria-label]="label()">
        <polyline [attr.points]="p.line" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" class="stroke-brand" />
        <circle [attr.cx]="p.last.x" [attr.cy]="p.last.y" r="3.5" class="fill-brand" />
      </svg>
    }
  `,
})
export class Sparkline {
  /** Oldest first. */
  readonly values = input.required<readonly number[]>();
  readonly label = input<string>('');

  protected readonly viewBox = `0 0 ${WIDTH} ${HEIGHT}`;

  protected readonly points = computed(() => {
    const values = this.values();
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const step = (WIDTH - PAD * 2) / (values.length - 1);
    const coords = values.map((v, i) => ({
      x: PAD + i * step,
      // Higher values higher up; a flat series sits in the middle.
      y: max === min ? HEIGHT / 2 : PAD + (1 - (v - min) / span) * (HEIGHT - PAD * 2),
    }));
    return { line: coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '), last: coords[coords.length - 1] };
  });
}
