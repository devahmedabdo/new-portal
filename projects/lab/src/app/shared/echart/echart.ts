import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import type { ECharts, EChartsCoreOption } from 'echarts/core';

/**
 * One ECharts chart, drawn from a single options object.
 *
 * - The library is imported on first draw (`echarts-setup.ts`), so it stays
 *   out of the page's chunk until a chart is actually on screen.
 * - It follows its box: a ResizeObserver resizes the canvas when the card
 *   does — a sidebar collapsing, a phone rotating.
 * - Always laid out left to right, in Arabic too: time runs left to right on
 *   every axis a reader has learned.
 * - The page's own font is read off the element and handed to the canvas,
 *   which cannot inherit CSS; the first draw waits for fonts to load, so
 *   Arabic text is never drawn in a fallback face.
 *
 * Nothing is drawn where there is no layout engine — a test's jsdom has no
 * ResizeObserver and no 2D context. The chart's table view carries the same
 * numbers.
 */
@Component({
  selector: 'app-echart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `<div #host dir="ltr" class="w-full" [style.height.px]="height()"></div>`,
})
export class EChart {
  readonly options = input.required<EChartsCoreOption>();
  /** The chart's full height, axis labels included — the card never gets a nested scroll. */
  readonly height = input(260);

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private chart: ECharts | null = null;
  private creating: Promise<void> | null = null;
  private latest: EChartsCoreOption | null = null;
  private resize: ResizeObserver | null = null;
  private destroyed = false;

  constructor() {
    afterRenderEffect(() => {
      const options = this.options();
      this.height();
      untracked(() => void this.draw(options));
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.resize?.disconnect();
      this.chart?.dispose();
      this.chart = null;
    });
  }

  private async draw(options: EChartsCoreOption): Promise<void> {
    if (!canDraw()) return;
    this.latest = options;
    if (this.chart) {
      // Replaced, not merged: a series that left (a role without invoices)
      // must leave the chart too.
      this.chart.setOption(withFont(options, this.host().nativeElement), { notMerge: true });
      this.chart.resize();
      return;
    }
    this.creating ??= this.create();
    await this.creating;
  }

  private async create(): Promise<void> {
    const [{ echarts }] = await Promise.all([import('./echarts-setup'), document.fonts?.ready]);
    if (this.destroyed || !this.latest) return;
    const element = this.host().nativeElement;
    this.chart = echarts.init(element, null, { renderer: 'canvas' });
    this.chart.setOption(withFont(this.latest, element), { notMerge: true });
    this.resize = new ResizeObserver(() => this.chart?.resize());
    this.resize.observe(element);
  }
}

/** The page font, handed to the canvas. */
function withFont(options: EChartsCoreOption, element: HTMLElement): EChartsCoreOption {
  const fontFamily = getComputedStyle(element).fontFamily;
  const textStyle = (options['textStyle'] as Record<string, unknown> | undefined) ?? {};
  return { ...options, textStyle: { ...textStyle, fontFamily } };
}

/** A real browser: jsdom has neither a ResizeObserver nor a 2D context. */
function canDraw(): boolean {
  if (typeof ResizeObserver === 'undefined' || typeof navigator === 'undefined') return false;
  return !/jsdom/i.test(navigator.userAgent);
}
