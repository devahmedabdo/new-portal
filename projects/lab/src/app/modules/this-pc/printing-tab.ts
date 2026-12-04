import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PrintService } from '@space/core-print';
import { Alert, Btn, Card, Option, Select } from '@space/ui';

import { DesktopPrinter, DesktopPrinters, PRINT_KINDS, PrintKind, canPrint } from '../../core/desktop/desktop';
import { SampleLabelSettings } from '../visits/labels/sample-label-settings';
import { labelSize } from '../visits/labels/sample-labels';
import { InvoicePaperSettings, invoicePage, invoiceWidth } from '../visits/print/invoice-paper';
import { PrintingTestSheet } from './printing-test-sheet';
import { ThisPcState } from './this-pc.state';

/**
 * The printer each kind of job goes to on THIS PC (D31) — the results report,
 * the tube labels, the client's invoice — so printing does not ask every time. A kind left on "ask
 * every time" opens the print dialog as before. Kept in the desktop app's own
 * settings: another PC at the same laboratory chooses its own.
 *
 * Only in the desktop app (the page needs its bridge): a browser cannot print
 * without its dialog, whatever a page asks. A shell from before this says so
 * and offers nothing.
 */
@Component({
  selector: 'app-this-pc-printing',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, Select, Option],
  templateUrl: './printing-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrintingTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);
  private readonly printService = inject(PrintService);
  private readonly labelSettings = inject(SampleLabelSettings);
  private readonly invoicePaper = inject(InvoicePaperSettings);

  protected readonly kinds = PRINT_KINDS;
  protected readonly supported = canPrint(this.state.bridge);
  /** This PC's printers; null until the shell answers. */
  protected readonly printers = signal<DesktopPrinter[] | null>(null);
  protected readonly loadFailed = signal(false);
  protected readonly saving = signal(false);
  protected readonly message = signal('');

  private readonly loaded = this.saved();
  protected readonly form = new FormGroup({
    report: new FormControl(this.loaded.report, { nonNullable: true }),
    labels: new FormControl(this.loaded.labels, { nonNullable: true }),
    invoice: new FormControl(this.loaded.invoice, { nonNullable: true }),
  });

  constructor() {
    if (this.supported) void this.load();
  }

  private saved(): DesktopPrinters {
    // A shell from before the invoice kind saved none: it asks, as a new choice does.
    return { report: '', labels: '', invoice: '', ...this.state.settings()?.printers };
  }

  private async load(): Promise<void> {
    const bridge = this.state.bridge;
    if (!canPrint(bridge)) return;
    try {
      this.printers.set(await bridge.printers());
    } catch {
      this.loadFailed.set(true);
      this.printers.set([]);
    }
  }

  /**
   * A printer chosen for this kind that this PC does not have any more. Kept
   * in the list, marked, rather than quietly replaced — and until another is
   * chosen, that kind's jobs open the dialog.
   */
  protected missing(kind: PrintKind): string {
    const chosen = this.form.controls[kind].value;
    const printers = this.printers();
    return chosen && printers && !printers.some((printer) => printer.name === chosen) ? chosen : '';
  }

  protected async save(): Promise<boolean> {
    const bridge = this.state.bridge;
    if (!canPrint(bridge)) return false;
    this.saving.set(true);
    this.message.set('');
    try {
      const result = await bridge.savePrinters(this.form.getRawValue());
      this.state.adopt(result);
      if (result.saveProblems?.length) {
        this.message.set(result.saveProblems.map((problem) => this.state.describe(problem)).join(' · '));
        return false;
      }
      this.form.markAsPristine();
      this.message.set(this.transloco.translate('lis.thisPc.saved'));
      return true;
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * A test page on the kind's own paper, through the same path as a real job:
   * so it proves the printer, the paper and the "no dialog" together. Saves
   * first if the choice was changed — a test of an unsaved choice would go
   * to the old printer.
   */
  protected async test(kind: PrintKind): Promise<void> {
    if (this.form.dirty && !(await this.save())) return;
    const chosen = this.form.controls[kind].value;
    const printer = this.printers()?.find((p) => p.name === chosen)?.displayName ?? chosen;
    const label = labelSize(this.labelSettings.preferences().size);
    this.printService.printComponent(PrintingTestSheet, {
      inputs: { kind, printer, width: label.width, height: label.height, rollWidth: invoiceWidth(this.invoicePaper.paper()) },
      title: `Space Lab — ${this.transloco.translate('lis.thisPc.printing.sheet.title')}`,
      page:
        kind === 'labels'
          ? { size: `${label.width}mm ${label.height}mm`, margin: '0' }
          : kind === 'invoice'
            ? invoicePage(this.invoicePaper.paper(), 3, 1)
            : { size: 'A4', margin: '15mm' },
      kind,
    });
  }
}
