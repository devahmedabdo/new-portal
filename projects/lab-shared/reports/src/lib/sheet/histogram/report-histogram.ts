import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { ReportHistogram } from '../../report-design.models';

/** The drawing's own units: one per channel across, a hundred up. */
export const HISTOGRAM_BOX = { height: 100 } as const;

/** What a curve becomes on the page: its outline, the area under it, and its dividing lines. */
export interface HistogramGeometry {
  width: number;
  line: string;
  area: string;
  dividers: number[];
}

/**
 * A curve's geometry from its heights — scaled to its own tallest channel, so
 * a count of 12,000 and one of 3,000 fill the frame alike, as every analyser
 * draws them — and its dividing lines at their channels, kept inside it. Null
 * with fewer than two points.
 */
export function histogramGeometry(points: readonly number[] | null | undefined, lines?: readonly number[] | null): HistogramGeometry | null {
  if (!points || points.length < 2) return null;
  const width = points.length - 1;
  const top = Math.max(...points) || 1;
  // A hair under the top, so the tallest peak's stroke is not cut by the frame.
  const y = (value: number) => +(HISTOGRAM_BOX.height - (Math.max(0, value) / top) * HISTOGRAM_BOX.height * 0.94).toFixed(2);
  const line = points.map((value, x) => `${x === 0 ? 'M' : 'L'}${x} ${y(value)}`).join(' ');
  return {
    width,
    line,
    area: `${line} L${width} ${HISTOGRAM_BOX.height} L0 ${HISTOGRAM_BOX.height} Z`,
    dividers: (lines ?? []).filter((at) => Number.isFinite(at) && at >= 0 && at <= width),
  };
}

/** WBC, RBC, PLT — the names every laboratory reads them by, in either language. */
export const HISTOGRAM_TITLES: Record<ReportHistogram['kind'], string> = { wbc: 'WBC', rbc: 'RBC', plt: 'PLT', other: '' };

/** A histogram's heading: its kind's name, else the name the analyser gave it. */
export function histogramTitle(histogram: ReportHistogram): string {
  return HISTOGRAM_TITLES[histogram.kind] || histogram.name || '';
}

/** Text going into markup. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * One histogram as plain HTML, for a WRITTEN report's `{{histogram.wbc}}`
 * (`report-content.ts`): the same frame and drawing as `ReportHistogramView`,
 * in markup the report's HTML cleaner keeps — so the curve drawn from numbers
 * is an SVG as an `<img>` (an SVG shown as a picture runs nothing), and the
 * analyser's own picture is that picture. Empty when there is nothing to draw.
 */
export function histogramMarkup(histogram: ReportHistogram, heightMm = 22): string {
  const g = histogramGeometry(histogram.points, histogram.lines);
  let src = '';
  if (g) {
    const h = HISTOGRAM_BOX.height;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.width} ${h}" preserveAspectRatio="none">` +
      `<path d="${g.area}" fill="#000" fill-opacity="0.1"/>` +
      g.dividers
        .map((at) => `<line x1="${at}" x2="${at}" y1="0" y2="${h}" stroke="#000" stroke-opacity="0.55" stroke-width="0.8" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`)
        .join('') +
      `<path d="${g.line}" fill="none" stroke="#000" stroke-width="1.3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>` +
      '</svg>';
    src = `data:image/svg+xml;base64,${btoa(svg)}`;
  } else if (histogram.src) {
    src = histogram.src;
  }
  if (!src) return '';
  const title = histogramTitle(histogram);
  return (
    '<figure style="margin:0 0 6px">' +
    (title ? `<figcaption style="margin-bottom:2px;font-size:10px;font-weight:600;line-height:1.2">${escapeHtml(title)}</figcaption>` : '') +
    // Channels run left to right in either language, as on the sheet.
    `<div dir="ltr" style="height:${heightMm}mm;border:1px solid rgba(0,0,0,0.3)">` +
    `<img src="${escapeHtml(src)}" alt="" style="display:block;width:100%;height:100%;object-fit:contain">` +
    '</div></figure>'
  );
}

/**
 * One histogram, drawn into the `<figure>` it sits on — the sheet's last
 * column, beside the blood count — in ONE frame whatever sent it: the curve
 * drawn here from its numbers, black on a light wash with its dividing lines
 * dashed, or the analyser's own picture fitted into the same box. A count from
 * one analyser and a count from another print alike as far as the data allows.
 *
 * One ink, as the trend chart: a photocopy reads it the same.
 */
@Component({
  selector: 'figure[labReportHistogram]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figcaption class="mb-0.5 text-[10px] font-semibold leading-tight" data-histogram-title>{{ title() }}</figcaption>
    <!-- Channels run left to right in either language: pinned, so an Arabic page does not mirror the curve. -->
    <div class="border border-black/30" [style.height.mm]="height()" direction="ltr" dir="ltr">
      @if (geometry(); as g) {
        <svg [attr.viewBox]="'0 0 ' + g.width + ' ' + box.height" preserveAspectRatio="none" class="block size-full"
          role="img" [attr.aria-label]="title()" data-histogram-curve>
          <path [attr.d]="g.area" fill="#000" fill-opacity="0.1"></path>
          @for (at of g.dividers; track $index) {
            <line [attr.x1]="at" [attr.x2]="at" y1="0" [attr.y2]="box.height" stroke="#000" stroke-opacity="0.55"
              stroke-width="0.8" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" data-histogram-divider></line>
          }
          <path [attr.d]="g.line" fill="none" stroke="#000" stroke-width="1.3" stroke-linejoin="round"
            vector-effect="non-scaling-stroke"></path>
        </svg>
      } @else if (histogram().src; as src) {
        <img [src]="src" alt="" class="block size-full object-contain" data-histogram-image />
      }
    </div>
  `,
})
export class ReportHistogramView {
  readonly histogram = input.required<ReportHistogram>();
  /** The frame's height on paper — one for every histogram, so a column of three lines up. */
  readonly height = input(22);

  protected readonly box = HISTOGRAM_BOX;
  protected readonly geometry = computed(() => histogramGeometry(this.histogram().points, this.histogram().lines));
  protected readonly title = computed(() => histogramTitle(this.histogram()));
}
