import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { code128Bars } from '@space/core-print';
import { tube as tubeByCode } from '@space/core-lab-catalogue';
import { LocalizedPipe } from '@space/core-translate';

import { SampleLabelData } from './sample-labels';

/**
 * One tube label: the visit's barcode, the patient, the container and the codes
 * of the tests it is for.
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
@Component({
  selector: 'app-sample-label',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TranslocoDirective, LocalizedPipe],
  template: `
    <div class="label" *transloco="let t" [style.inline-size.mm]="width()" [style.block-size.mm]="height()">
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

      <div class="label__code">{{ label().barcode }}</div>

      <div class="label__bottom">
        <span class="label__specimen" dir="auto" data-label-specimen>
          @if (drawnTube(); as drawn) {
            {{ drawn.name | localized }}
          } @else {
            {{ t('lis.sampleType.' + label().sampleType) }}
          }
        </span>
        <span class="label__tests" data-label-tests>{{ label().tests.join(' · ') }}</span>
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

    .label__code {
      font-size: 2.2mm;
      font-weight: 600;
      text-align: center;
      letter-spacing: 0.2mm;
    }

    .label__bottom {
      font-size: 2.1mm;
    }

    .label__specimen {
      flex: none;
      max-inline-size: 45%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 700;
    }

    .label__tests {
      min-inline-size: 0;
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow-wrap: anywhere;
    }
  `,
})
export class SampleLabel {
  /** The tube this label is for; null where the tests named none. */
  protected readonly drawnTube = computed(() => tubeByCode(this.label().tube));

  readonly label = input.required<SampleLabelData>();
  /** Millimetres. */
  readonly width = input(50);
  readonly height = input(25);

  protected readonly bars = computed(() => code128Bars(this.label().barcode));
}
