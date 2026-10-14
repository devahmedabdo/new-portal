import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { StockLotRow } from '../../modules/inventory/data-access/stock.models';
import { encodeCode128B } from './code128';

/**
 * One printed label for one lot — the thing that gets stuck on the reel.
 *
 * ## The barcode is the lot's own code
 *
 * `ErpStockLot.barcode` is optional and nothing generates it, so a reel made by
 * a cut or a run has none. Rather than stamp a second identifier that could
 * drift from the first, the LABEL PRINTS THE CODE and the scan endpoint matches
 * it. `barcode` is preferred when present, because that is a supplier's own
 * label already on the bale — a genuinely different string.
 *
 * ## Bars as elements, never as `innerHTML`
 *
 * The encoder can emit an SVG string, and binding it would need a sanitizer
 * bypass on every label. Rendering the rectangles as real template elements
 * avoids trusting a string built from database content, and it costs nothing:
 * it is the same rectangles either way.
 *
 * ## What is on it, and why each thing earned its place
 *
 * A label is read across a dim warehouse by somebody wearing gloves, so the code
 * is the largest thing on it and everything else is support. The weight is
 * `initialQuantity` — what the parcel WAS when made — never `remainingQuantity`:
 * a label is printed once and stuck on, while what is left changes every time
 * the reel is used, so a printed remaining quantity is a lie by the second day.
 */
@Component({
  selector: 'app-lot-label',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, TranslocoDirective, LocalizedPipe],
  template: `
    <div class="label" *transloco="let t">
      <div class="label__head">
        <span class="label__item">{{ lot().item?.name | localized }}</span>
        @if (lot().measured?.grade; as grade) {
          <span class="label__grade">{{ grade }}</span>
        }
      </div>

      @if (bars(); as symbol) {
        <svg
          class="label__barcode"
          [attr.viewBox]="'0 0 ' + symbol.width + ' 100'"
          preserveAspectRatio="none"
          shape-rendering="crispEdges"
          role="img"
          [attr.aria-label]="value()"
        >
          @for (bar of symbol.bars; track $index) {
            <rect [attr.x]="bar.x" y="0" [attr.width]="bar.width" height="100" fill="#000" />
          }
        </svg>
      } @else {
        <!--
          The code holds a character outside Code 128B and could not be encoded.
          Printing the text alone is honest; printing a partial barcode would
          scan cleanly as a DIFFERENT reel.
        -->
        <div class="label__unscannable">{{ t('factory.labels.unscannable') }}</div>
      }

      <div class="label__code">{{ value() }}</div>

      <dl class="label__facts">
        <div>
          <dt>{{ t('factory.labels.weight') }}</dt>
          <dd>{{ lot().initialQuantity | number: '1.0-2' }}</dd>
        </div>
        <div>
          <dt>{{ t('factory.labels.location') }}</dt>
          <dd>{{ lot().warehouse?.name | localized }}{{ location() }}</dd>
        </div>
        @if (spec(); as text) {
          <div class="label__facts-wide">
            <dt>{{ t('factory.labels.spec') }}</dt>
            <dd>{{ text }}</dd>
          </div>
        }
        <div>
          <dt>{{ t('factory.labels.produced') }}</dt>
          <dd>{{ (lot().producedAt | date: 'yyyy-MM-dd') || '—' }}</dd>
        </div>
        @if (lot().supplierLotNo; as supplierLot) {
          <div>
            <dt>{{ t('factory.labels.supplierLot') }}</dt>
            <dd>{{ supplierLot }}</dd>
          </div>
        }
      </dl>
    </div>
  `,
  styles: `
    .label {
      /*
       * 100 × 70 mm — the commonest thermal label stock, and it also tiles two
       * across on A4, which is what a factory without a label printer uses.
       * Millimetres rather than pixels because this is measured against
       * physical stock, and a pixel is whatever the printer decides it is.
       */
      inline-size: 100mm;
      block-size: 70mm;
      padding: 4mm;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 2mm;
      /*
       * Always black on white, whatever the app's theme. A label printed from a
       * dark-mode screen would come out as a solid black rectangle.
       */
      color: #000;
      background: #fff;
      border: 0.3mm solid #000;
      font-family: system-ui, sans-serif;
      overflow: hidden;
      /* A code, a barcode and a weight are read left-to-right even in an Arabic
         interface, and mirroring them makes the label unreadable. */
      direction: ltr;
      text-align: left;
    }

    .label__head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 2mm;
      font-size: 3.4mm;
      font-weight: 600;
      border-block-end: 0.2mm solid #000;
      padding-block-end: 1mm;
    }

    .label__item {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .label__grade {
      flex: none;
      font-weight: 700;
    }

    .label__barcode {
      /*
       * Fixed height, full width. A preserveAspectRatio of none lets the bars
       * stretch to the label's width — a scanner reads the RATIO of bar widths,
       * which a uniform horizontal scale preserves exactly.
       */
      inline-size: 100%;
      block-size: 16mm;
      display: block;
    }

    .label__code {
      font-size: 6mm;
      font-weight: 700;
      letter-spacing: 0.4mm;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }

    .label__unscannable {
      block-size: 16mm;
      display: grid;
      place-items: center;
      font-size: 3mm;
      border: 0.2mm dashed #000;
    }

    .label__facts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1mm 3mm;
      margin: 0;
      font-size: 2.8mm;
      line-height: 1.3;
    }

    .label__facts-wide {
      grid-column: 1 / -1;
    }

    .label__facts dt {
      font-weight: 400;
      opacity: 0.75;
    }

    .label__facts dd {
      margin: 0;
      font-weight: 600;
    }
  `,
})
export class LotLabel {
  readonly lot = input.required<StockLotRow>();

  /**
   * What the bars encode.
   *
   * A supplier's own barcode wins when the bale came with one, because that is
   * the label already stuck to it. Otherwise the lot's code, which the scan
   * endpoint matches for exactly this reason.
   */
  protected readonly value = computed(
    () => this.lot().barcode?.trim() || this.lot().code,
  );

  /** The symbol, sized to its own module count so the SVG can stretch. */
  protected readonly bars = computed(() => {
    const symbol = encodeCode128B(this.value());
    if (!symbol) return null;
    const quiet = 10;
    return {
      // The quiet zone is part of the symbol, not a margin: a scanner needs
      // blank space to find the edges, and a barcode flush to the label's
      // border simply does not read.
      width: symbol.modules + quiet * 2,
      bars: symbol.bars.map((bar) => ({ x: bar.x + quiet, width: bar.width })),
    };
  });

  /** ` · A-12` when the reel has a bay, nothing when it does not. */
  protected readonly location = computed(() => {
    const at = this.lot().location?.trim();
    return at ? ` · ${at}` : '';
  });

  /** gsm, width and moisture on one line — what a reel is identified by. */
  protected readonly spec = computed(() => {
    const measured = this.lot().measured;
    if (!measured) return '';
    const parts: string[] = [];
    if (measured.gsm) parts.push(`${measured.gsm} g/m²`);
    if (measured.width) parts.push(`${measured.width} mm`);
    if (measured.moisture != null) parts.push(`${measured.moisture}%`);
    return parts.join(' · ');
  });
}
