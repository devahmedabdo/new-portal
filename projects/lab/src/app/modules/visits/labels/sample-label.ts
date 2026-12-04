import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { code128Bars } from '@space/core-print';
import { tube as tubeByCode } from '@lab-shared/catalogue';

import { SampleType } from '../../../core/models/lis.enums';
import { fitLabelTests, SampleLabelData } from './sample-labels';

/**
 * One tube label: the tube's sample ID, the patient, the container and the
 * abbreviations of the tests it is for — as many as it has room for, then `+N`
 * (`fitLabelTests`): the barcode, not this line, is what the analyser reads.
 *
 * Measured in millimetres against physical stock — a pixel is whatever the
 * printer decides — and always black on white, whatever the app's theme. It
 * reads left to right even in an Arabic interface: a code and a barcode do, and
 * mirroring them makes a label unreadable. A patient name typed in Arabic still
 * runs right to left inside its own box (`dir="auto"`).
 *
 * The bars are rectangles in the template, never an SVG string bound as HTML.
 * A value outside Code 128B prints its text and no bars — a partial barcode
 * would scan as a DIFFERENT visit.
 */
/** The sample types as a label prints them — in English, whatever the interface's language. */
const SAMPLE_TYPE_EN: Record<SampleType, string> = {
  blood: 'Blood',
  urine: 'Urine',
  stool: 'Stool',
  culture: 'Culture',
  swab: 'Swab',
  other: 'Other',
};

@Component({
  selector: 'app-sample-label',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    <div class="label" [style.inline-size.mm]="width()" [style.block-size.mm]="height()">
      <div class="label__top">
        <span class="label__patient" dir="auto">{{ label().patientName }}</span>
        <span class="label__date">{{ label().date | date: 'dd/MM HH:mm' }}</span>
      </div>

      @if (bars(); as symbol) {
        <svg
          class="label__barcode"
          [attr.viewBox]="'0 0 ' + symbol.width + ' 100'"
          preserveAspectRatio="none"
          shape-rendering="crispEdges"
          role="img"
          [attr.aria-label]="label().barcode"
          data-label-barcode
        >
          @for (bar of symbol.bars; track $index) {
            <rect [attr.x]="bar.x" y="0" [attr.width]="bar.width" height="100" fill="#000" />
          }
        </svg>
      } @else {
        <div class="label__unscannable">{{ label().barcode }}</div>
      }

      <!-- The ID and the sample on one line (the owner, 2026-12-03); the tests get the next line whole. -->
      <div class="label__id-row">
        <span class="label__code" data-label-code>{{ label().barcode }}</span>
        <span class="label__specimen" data-label-specimen>{{ specimen() }}</span>
      </div>

      <div class="label__bottom">
        <span class="label__tests" data-label-tests [style.--label-lines]="lines()"
          >{{ fitted().shown.join(' · ') }}@if (fitted().more) {<b data-label-more> +{{ fitted().more }}</b>}</span
        >
      </div>
    </div>
  `,
  styles: `
    .label {
      box-sizing: border-box;
      padding: 1mm 1.5mm;
      display: flex;
      flex-direction: column;
      gap: 0.3mm;
      overflow: hidden;
      color: #000;
      background: #fff;
      font-family: system-ui, 'Noto Kufi Arabic Variable', sans-serif;
      line-height: 1.15;
      direction: ltr;
      text-align: left;
    }

    .label__top,
    .label__bottom {
      display: flex;
      align-items: baseline;
      gap: 1mm;
      min-inline-size: 0;
    }

    .label__top {
      justify-content: space-between;
      font-size: 2.3mm;
      font-weight: 700;
    }

    .label__patient {
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .label__date {
      flex: none;
      font-weight: 400;
    }

    .label__barcode {
      /* Stretched to the label's width: a scanner reads the RATIO of bar widths,
         which a uniform horizontal scale keeps exactly. */
      display: block;
      inline-size: 100%;
      flex: 1 1 auto;
      min-block-size: 6mm;
    }

    .label__unscannable {
      flex: 1 1 auto;
      display: grid;
      place-items: center;
      border: 0.2mm dashed #000;
      font-size: 2.2mm;
    }

    .label__id-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 1.5mm;
      min-inline-size: 0;
    }

    .label__code {
      flex: none;
      font-size: 2.2mm;
      font-weight: 600;
      letter-spacing: 0.2mm;
    }

    .label__bottom {
      font-size: 2.1mm;
    }

    .label__specimen {
      min-inline-size: 0;
      font-size: 2.1mm;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 700;
    }

    .label__tests {
      flex: 1 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      display: -webkit-box;
      /* A safety net only: fitLabelTests() already chose what fits. */
      -webkit-line-clamp: var(--label-lines, 2);
      -webkit-box-orient: vertical;
      overflow-wrap: anywhere;
    }
  `,
})
export class SampleLabel {
  /** The tube this label is for; null where the tests named none. */
  protected readonly drawnTube = computed(() => tubeByCode(this.label().tube));

  /**
   * The tube, or the sample type, in ENGLISH whatever the interface's language
   * (the owner, 2026-12-03): a label is read at the bench and by whoever the tube
   * is sent to, and the rest of it — codes, abbreviations — is English already.
   */
  protected readonly specimen = computed(() => {
    const name = this.drawnTube()?.name as { ar?: string; en?: string } | string | undefined;
    const english = typeof name === 'string' ? name : name?.en || name?.ar;
    return english || SAMPLE_TYPE_EN[this.label().sampleType] || this.label().sampleType;
  });

  readonly label = input.required<SampleLabelData>();
  /** Millimetres. */
  readonly width = input(50);
  readonly height = input(25);

  protected readonly bars = computed(() => code128Bars(this.label().barcode));

  /** Two lines of tests on a 25 mm label; four on a taller one (60 × 40). */
  protected readonly lines = computed(() => (this.height() >= 35 ? 4 : 2));

  /** The tests this label has room for, and how many more there are. */
  protected readonly fitted = computed(() => {
    // The whole line is theirs: the sample sits beside the ID, above them.
    return fitLabelTests(this.label().tests, { widthMm: this.width(), lines: this.lines(), specimen: 0 });
  });
}
