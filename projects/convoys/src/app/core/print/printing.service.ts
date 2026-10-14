import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PrintService } from '@space/core-print';

import { ConvoysStore } from '../data/convoys.store';
import { LabTest, Visit } from '../data/models';
import { AccountsPrint, PriceListPrint, WorklistPrint } from './list-prints';
import { ReceiptPrint } from './receipt-print';

/**
 * Every printable document in one place.
 *
 * `PrintService` renders a component into an off-screen host and prints that,
 * so a document is a real component with inputs rather than a page dressed up
 * with `print:hidden` classes. The document title matters: browsers use it as
 * the default filename when the user picks "Save as PDF", which is how a
 * receipt becomes `receipt-104.pdf` instead of `القوافل.pdf`.
 */
@Injectable({ providedIn: 'root' })
export class PrintingService {
  private readonly printer = inject(PrintService);
  private readonly convoys = inject(ConvoysStore);
  private readonly transloco = inject(TranslocoService);

  printReceipt(visit: Visit): void {
    this.printer.printComponent(ReceiptPrint, {
      inputs: { visit, convoy: this.convoys.byId(visit.convoyId) ?? null },
      title: `receipt-${visit.code}`,
    });
  }

  printPriceList(tests: readonly LabTest[]): void {
    this.printer.printComponent(PriceListPrint, {
      inputs: { tests },
      title: this.transloco.translate('cv.priceList.title'),
    });
  }

  printWorklist(visits: readonly Visit[]): void {
    const convoy = this.convoys.active();
    this.printer.printComponent(WorklistPrint, {
      inputs: { visits, convoy },
      title: `${this.transloco.translate('cv.lab.worklist')} — ${convoy?.name ?? ''}`,
    });
  }

  printAccounts(visits: readonly Visit[]): void {
    const convoy = this.convoys.active();
    this.printer.printComponent(AccountsPrint, {
      inputs: { visits, convoy },
      title: `${this.transloco.translate('cv.accounts.title')} — ${convoy?.name ?? ''}`,
    });
  }
}
