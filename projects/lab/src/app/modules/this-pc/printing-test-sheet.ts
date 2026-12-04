import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { PrintKind } from '../../core/desktop/desktop';

/**
 * The page *This PC → Printing* prints to try a printer: on A4 for reports, on
 * one tube label for labels, on the invoice's paper (a receipt roll) for invoices — the same paper the real jobs ask for, so a label
 * printer fed the wrong size shows it here and not on a patient's tube.
 */
@Component({
  selector: 'app-printing-test-sheet',
  imports: [TranslocoDirective, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (kind() === 'labels') {
        <div class="flex flex-col items-center justify-center overflow-hidden text-center text-black"
          [style.width.mm]="width()" [style.height.mm]="height()" style="font-size: 8pt; line-height: 1.2">
          <strong style="font-size: 10pt">Space Lab</strong>
          <span>{{ t('lis.thisPc.printing.sheet.title') }}</span>
          <span>{{ printedAt | date: 'yyyy-MM-dd HH:mm' }}</span>
        </div>
      } @else if (kind() === 'invoice' && rollWidth()) {
        <div class="grid gap-1 text-center text-black" [style.width.mm]="rollWidth()" style="font-size: 9pt; line-height: 1.3">
          <strong style="font-size: 11pt">Space Lab</strong>
          <span>{{ t('lis.thisPc.printing.sheet.title') }}</span>
          <span>{{ t('lis.thisPc.printing.kinds.invoice') }}</span>
          <span>{{ printer() }}</span>
          <span>{{ printedAt | date: 'yyyy-MM-dd HH:mm' }}</span>
        </div>
      } @else {
        <div class="grid gap-4 text-black" style="font-size: 12pt">
          <h1 style="font-size: 20pt; font-weight: 700">Space Lab — {{ t('lis.thisPc.printing.sheet.title') }}</h1>
          <p>{{ t('lis.thisPc.printing.sheet.body', { kind: t('lis.thisPc.printing.kinds.' + kind()) }) }}</p>
          <p>{{ t('lis.thisPc.printing.sheet.printer') }}: <strong>{{ printer() }}</strong></p>
          <p>{{ t('lis.thisPc.printing.sheet.at') }}: {{ printedAt | date: 'yyyy-MM-dd HH:mm' }}</p>
        </div>
      }
    </ng-container>
  `,
})
export class PrintingTestSheet {
  readonly kind = input.required<PrintKind>();
  readonly printer = input('');
  /** One label's size, in millimetres (labels only). */
  readonly width = input(50);
  readonly height = input(25);
  /** A receipt roll's printable width, in millimetres (invoices on a roll only). */
  readonly rollWidth = input<number | null>(null);
  protected readonly printedAt = new Date();
}
