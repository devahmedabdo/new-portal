import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { HISTORY_SIZE, Reading } from '../system-status';

const W = 160;
const H = 40;
const PAD = 4;

/**
 * One part's answer time over the last five minutes: a 2px line in the
 * recessive ink, the newest reading as an accent dot at the right, and a gap —
 * with a mark on the baseline — wherever it did not answer.
 *
 * Hover or arrow keys read any reading back (value first, then the time); the
 * same value is always on the card as text, so the line only adds the shape.
 */
@Component({
  selector: 'app-latency-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <div
        class="relative outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded"
        tabindex="0"
        role="img"
        [attr.aria-label]="summary()"
        (pointermove)="track($event)"
        (pointerleave)="hover.set(null)"
        (blur)="hover.set(null)"
        (keydown)="step($event)"
        data-sparkline
      >
        <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" class="block h-10 w-full" preserveAspectRatio="none" aria-hidden="true">
          <line [attr.x1]="PAD" [attr.x2]="W - PAD" [attr.y1]="H - PAD" [attr.y2]="H - PAD" class="stroke-edge" stroke-width="1" vector-effect="non-scaling-stroke" />
          @for (segment of geometry().segments; track $index) {
            <path [attr.d]="segment" fill="none" class="stroke-ink-muted" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
          }
          @for (gap of geometry().gaps; track $index) {
            <line [attr.x1]="gap" [attr.x2]="gap" [attr.y1]="H - PAD - 4" [attr.y2]="H - PAD" class="stroke-error-500" stroke-width="2" vector-effect="non-scaling-stroke" />
          }
          @if (hover() !== null) {
            <line [attr.x1]="geometry().xs[hover()!]" [attr.x2]="geometry().xs[hover()!]" [attr.y1]="PAD / 2" [attr.y2]="H - PAD" class="stroke-ink-secondary" stroke-width="1" vector-effect="non-scaling-stroke" />
          }
        </svg>
        <!-- The dots in HTML, so they stay round however the line is stretched. -->
        @if (geometry().last; as last) {
          <span class="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-500 ring-2 ring-panel"
            [style.left.%]="(last.x / W) * 100" [style.top.%]="(last.y / H) * 100"></span>
        }
        @if (hover() !== null && geometry().ys[hover()!] !== null) {
          <span class="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink ring-2 ring-panel"
            [style.left.%]="(geometry().xs[hover()!] / W) * 100" [style.top.%]="(geometry().ys[hover()!]! / H) * 100"></span>
        }
        @if (hover() !== null) {
          @let reading = readings()[hover()!];
          <div class="pointer-events-none absolute bottom-full z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-edge bg-popover px-2 py-1 text-xs shadow-sm"
            [style.left.%]="(geometry().xs[hover()!] / W) * 100" data-sparkline-tip>
            <strong class="text-ink">{{ reading.ms === null ? t('portal.system.noAnswer') : t('portal.system.ms', { n: reading.ms }) }}</strong>
            <span class="ms-1 text-ink-secondary">{{ reading.at | date: 'HH:mm:ss' }}</span>
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class LatencySparkline {
  readonly readings = input.required<Reading[]>();
  /** What the line is of, for its accessible name. */
  readonly label = input('');

  protected readonly W = W;
  protected readonly H = H;
  protected readonly PAD = PAD;
  protected readonly hover = signal<number | null>(null);

  /** Positions: newest at the right edge, one step per reading of the full window. */
  protected readonly geometry = computed(() => {
    const readings = this.readings();
    const values = readings.map((r) => r.ms);
    const max = Math.max(1, ...values.filter((v): v is number => v !== null));
    const step = (W - 2 * PAD) / (HISTORY_SIZE - 1);
    const xs = readings.map((_, i) => W - PAD - (readings.length - 1 - i) * step);
    const ys = values.map((v) => (v === null ? null : H - PAD - (v / max) * (H - 2 * PAD - 2)));
    const segments: string[] = [];
    let current = '';
    ys.forEach((y, i) => {
      if (y === null) {
        if (current) segments.push(current);
        current = '';
        return;
      }
      current += `${current ? 'L' : 'M'}${xs[i].toFixed(1)} ${y.toFixed(1)} `;
    });
    if (current) segments.push(current);
    // A lone reading between gaps is a point, not a line: give it a stub.
    const drawn = segments.map((d) => (d.includes('L') ? d : `${d}l0.01 0`));
    const gaps = xs.filter((_, i) => ys[i] === null);
    const lastIndex = ys.length - 1;
    const last = lastIndex >= 0 && ys[lastIndex] !== null ? { x: xs[lastIndex], y: ys[lastIndex]! } : null;
    return { xs, ys, segments: drawn, gaps, last, max };
  });

  protected readonly summary = computed(() => {
    const values = this.readings().map((r) => r.ms).filter((v): v is number => v !== null);
    if (!values.length) return this.label();
    return `${this.label()}: ${values[values.length - 1]} ms (${Math.min(...values)}–${Math.max(...values)} ms)`;
  });

  protected track(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (!box.width || !this.readings().length) return;
    const x = ((event.clientX - box.left) / box.width) * W;
    const xs = this.geometry().xs;
    let nearest = 0;
    xs.forEach((value, i) => {
      if (Math.abs(value - x) < Math.abs(xs[nearest] - x)) nearest = i;
    });
    this.hover.set(nearest);
  }

  protected step(event: KeyboardEvent): void {
    const count = this.readings().length;
    if (!count || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    // Earlier is to the left on the line, whichever way the page reads.
    const at = this.hover() ?? count - 1;
    this.hover.set(Math.min(count - 1, Math.max(0, at + (event.key === 'ArrowLeft' ? -1 : 1))));
  }
}
