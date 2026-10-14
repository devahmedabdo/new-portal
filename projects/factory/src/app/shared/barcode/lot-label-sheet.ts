import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { StockLotRow } from '../../modules/inventory/data-access/stock.models';
import { LotLabel } from './lot-label';

/**
 * A page of labels — what `PrintService.printComponent` renders.
 *
 * ## Copies are expanded here, not in the caller
 *
 * A reel routinely gets two labels (one on each end, because whichever end
 * faces the aisle is not something the warehouse controls) and a pallet of
 * slit rolls gets one each. So the sheet takes `copies` and repeats each lot,
 * which keeps every caller from writing the same loop.
 *
 * ## Two across on A4, and why not a label printer's page size
 *
 * `@page` cannot be set per-component — it is a document-level rule — so a
 * dedicated 100×70 label printer needs the `@page` block in `styles.scss`
 * changed for that installation. A4 two-across is what works on the printer a
 * factory office already has, which is the one that matters on day one.
 *
 * `break-inside: avoid` is the whole reason this is a component rather than a
 * loop in a template: a label split across a page boundary prints half a
 * barcode, which scans as nothing at best.
 */
@Component({
  selector: 'app-lot-label-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LotLabel],
  template: `
    <div class="sheet">
      @for (lot of expanded(); track $index) {
        <app-lot-label [lot]="lot" />
      }
    </div>
  `,
  styles: `
    .sheet {
      display: flex;
      flex-wrap: wrap;
      gap: 4mm;
      align-content: flex-start;
      background: #fff;
      /* Labels read left-to-right regardless of the interface language, so the
         sheet must not mirror their order either. */
      direction: ltr;
    }

    app-lot-label {
      /* A label that straddles a page break prints half a barcode. */
      break-inside: avoid;
      page-break-inside: avoid;
    }
  `,
})
export class LotLabelSheet {
  readonly lots = input.required<StockLotRow[]>();

  /** How many of each. One is the ordinary case; two is a reel's both ends. */
  readonly copies = input(1);

  protected readonly expanded = computed(() => {
    // Clamped rather than trusted: a copies box somebody typed 500 into would
    // otherwise queue five hundred pages at the printer.
    const times = Math.max(1, Math.min(20, Math.floor(this.copies() || 1)));
    const out: StockLotRow[] = [];
    for (const lot of this.lots()) {
      for (let i = 0; i < times; i += 1) out.push(lot);
    }
    return out;
  });
}
