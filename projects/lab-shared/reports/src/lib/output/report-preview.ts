import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Selection } from '@space/ui';

import { Letterhead, ReportTemplateConfig, VisitReport } from '../report-design.models';
import { ReportSheet } from '../sheet/report-sheet';

/**
 * The live preview beside a designer: the report sheet at its paper size, over
 * whatever report it is given — sample results, the lab's profile — with the
 * template and letterhead as the form holds them.
 *
 * Its switch shows the sheet as printed on the lab's paper instead of as a PDF,
 * which is exactly where the two differ.
 */
@Component({
  selector: 'lab-report-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, Selection, ReportSheet],
  template: `
    <ng-container *transloco="let t">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-ink-secondary">{{ t('reportDesign.preview.hint') }}</p>
        <sa-selection type="switch" [ngModel]="printed()" (ngModelChange)="printed.set($event)">
          {{ t('reportDesign.preview.printed') }}
        </sa-selection>
      </div>
      <div class="overflow-auto rounded-lg bg-panel-secondary p-4">
        <lab-report-sheet
          [report]="report()"
          [chrome]="chrome()"
          [letterhead]="letterhead()"
          [mode]="printed() ? 'print' : 'pdf'"
          [paper]="true"
        ></lab-report-sheet>
      </div>
    </ng-container>
  `,
})
export class ReportPreview {
  readonly report = input.required<VisitReport>();
  readonly chrome = input<Partial<ReportTemplateConfig> | null>(null);
  readonly letterhead = input<Letterhead | null>(null);
  /** Show the sheet as it prints on the lab's paper, rather than as a PDF. */
  readonly printed = model(false);
}
