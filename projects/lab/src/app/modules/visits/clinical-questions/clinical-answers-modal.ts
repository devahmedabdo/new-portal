import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Btn } from '@space/ui';

import { ClinicalLine } from './clinical-summary';

export interface ClinicalAnswersModalData {
  /** The visit's code — the dialog's subtitle. */
  code: string;
  lines: ClinicalLine[];
}

/**
 * What reception answered to the clinical questions a visit's tests ask —
 * fasting and its hours, the blood thinner, the last dose — opened from an icon
 * on the visit (the owner, 2026-12-03: «خلي الاسئله السريريه تظهر في مودل يفتح
 * لما اغط على زرار بايقونه»). A "no" is a line too: a glucose read without
 * knowing the patient was NOT fasting is read wrong.
 */
@Component({
  selector: 'app-clinical-answers-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, LocalizedPipe, ModalShell, Btn],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.clinicalAnswers.title')" [subtitle]="data.code" size="md" variant="top">
        <dl class="divide-y divide-edge rounded-xl border border-edge" data-visit-clinical>
          @for (line of data.lines; track line.key) {
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3" [attr.data-visit-clinical-answer]="line.key">
              <dt class="text-sm text-ink-secondary">{{ line.question | localized }}</dt>
              <dd class="flex flex-wrap items-center gap-x-1.5 text-sm font-semibold text-ink">
                @if (line.answer) {
                  <span [class]="line.answer === 'yes' ? 'text-warning-700 dark:text-warning-400' : ''">{{ t('form.' + line.answer) }}</span>
                }
                @if (line.detail; as detail) {
                  @if (line.answer) { <span class="text-ink-secondary" aria-hidden="true">·</span> }
                  <span>{{ detail | localized }}</span>
                }
              </dd>
            </div>
          }
        </dl>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('lis.visits.clinicalAnswers.close') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ClinicalAnswersModal {
  protected readonly data = inject<ClinicalAnswersModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);

  protected close(): void {
    this.dialogRef.close();
  }
}
