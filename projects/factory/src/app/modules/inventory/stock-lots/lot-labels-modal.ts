import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl } from '@space/ui';

import { PrintService } from '../../../core/print/print.service';
import { LotLabel } from '../../../shared/barcode/lot-label';
import { LotLabelSheet } from '../../../shared/barcode/lot-label-sheet';
import { StockLotRow } from '../data-access/stock.models';

interface LabelsModalData {
  lots: StockLotRow[];
}

/**
 * The label print dialog — a preview, a copy count, and a print button.
 *
 * ## Why a preview at all
 *
 * The alternative is printing straight from the row action: one click, no
 * dialog. But a label is printed onto physical stock and then stuck to a reel,
 * and a wrong one is thrown away along with the label behind it on the roll.
 * Seeing it first costs a second and saves the sheet.
 *
 * The preview is the REAL component at its real size, not a mock-up. A preview
 * drawn differently from the thing it previews is worse than none.
 *
 * ## Only the first label is previewed
 *
 * Rendering thirty into a dialog to look at one design is slow for no gain —
 * they differ only in their data, and the sheet is what the printer receives.
 *
 * ## Copies default to one
 *
 * Two is common (a reel gets one on each end, since the warehouse does not
 * control which end faces the aisle) but defaulting to two doubles every job
 * for the people who want one, and the box is right there.
 */
@Component({
  selector: 'app-lot-labels-modal',
  templateUrl: './lot-labels-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, ModalShell, SaControl, Btn, Alert, LotLabel],
  styles: `
    .preview {
      display: grid;
      place-items: center;
      padding: 1rem;
      border-radius: 0.75rem;
      /* The label is white, so it needs a surface behind it that is not also
         white or it has no edges on screen. */
      background: var(--color-surface-sunken);
      overflow: auto;
    }
  `,
})
export class LotLabelsModal {
  private readonly dialogRef = inject(DialogRef);
  private readonly printer = inject(PrintService);

  protected readonly lots = signal<StockLotRow[]>(
    inject<LabelsModalData>(DIALOG_DATA).lots ?? [],
  );

  protected readonly first = computed(() => this.lots()[0] ?? null);

  protected readonly copies = signal(1);

  /**
   * Whether anything on this sheet cannot be encoded.
   *
   * Worth saying BEFORE the paper is used rather than discovering it on the
   * printed label: a code holding a character outside Code 128B prints its text
   * and no bars, which is a label somebody has to key by hand.
   */
  protected readonly unscannable = computed(() =>
    this.lots().filter((lot) => !/^[\x20-\x7E]+$/.test(lot.barcode?.trim() || lot.code)),
  );

  /** How many labels actually come out — what the button promises. */
  protected readonly total = computed(() => this.lots().length * this.clamped());

  private clamped(): number {
    // Clamped rather than trusted: a copies box somebody typed 500 into would
    // queue five hundred pages at the printer.
    return Math.max(1, Math.min(20, Math.floor(Number(this.copies()) || 1)));
  }

  protected print(): void {
    this.printer.printComponent(LotLabelSheet, {
      inputs: { lots: this.lots(), copies: this.clamped() },
      // The title becomes the file name when somebody saves as PDF rather than
      // printing, so it names what is in it.
      title:
        this.lots().length === 1 ? this.lots()[0].code : `labels-${this.lots().length}`,
    });
    this.dialogRef.close(true);
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
