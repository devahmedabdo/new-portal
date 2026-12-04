import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Btn, SaControl, Selection } from '@space/ui';
import { ModalShell } from '@space/ui-modal';

import { SUGGESTION_STATES, SuggestionRow, SuggestionState, SuggestionsApi } from './data-access/suggestions.api';

export interface SuggestionAnswerData {
  suggestion: SuggestionRow;
}

/**
 * One laboratory's suggestion, and the platform's answer: where it stands, what
 * the laboratory reads (the reply), the platform's own note (never shown to
 * them) and the release it shipped in. A new state or reply rings the author's
 * bell; the note alone does not.
 */
@Component({
  selector: 'app-suggestion-answer-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, SaControl, Selection, FormsModule, DatePipe, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="s.title" size="lg" variant="top">
        <div class="grid gap-4" data-suggestion-answer>
          <dl class="grid grid-cols-2 gap-3 text-sm">
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.suggestions.fields.customer') }}</dt><dd>{{ (s.customer?.name | localized) || s.customer?.code }} <span class="text-xs text-ink-secondary" dir="ltr">{{ s.customer?.code }}</span></dd></div>
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.suggestions.fields.author') }}</dt><dd>{{ s.authorName || '—' }}</dd></div>
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.suggestions.fields.kind') }}</dt><dd>{{ t('portal.suggestions.kinds.' + s.kind) }}</dd></div>
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.suggestions.fields.createdAt') }}</dt><dd><bdi dir="ltr">#{{ s.ref }}</bdi> · {{ s.createdAt | date: 'yyyy-MM-dd HH:mm' }}</dd></div>
            @if (s.area) {
              <div class="col-span-2"><dt class="text-xs text-ink-secondary">{{ t('portal.suggestions.fields.area') }}</dt><dd>{{ s.area }}</dd></div>
            }
            <div class="col-span-2"><dt class="text-xs text-ink-secondary">{{ t('portal.suggestions.fields.details') }}</dt><dd class="whitespace-pre-line">{{ s.details }}</dd></div>
          </dl>
          @if (s.hasImage) {
            @if (imageUrl(); as src) {
              <img [src]="src" alt="" class="max-h-96 rounded-lg border border-edge" data-answer-shot />
            } @else {
              <div><sa-btn icon="image" [loading]="loadingImage()" (clicked)="showImage()">{{ t('portal.suggestions.showImage') }}</sa-btn></div>
            }
          }

          <div class="grid gap-3 rounded-xl border border-edge p-3">
            <span class="text-sm font-medium text-ink">{{ t('portal.suggestions.fields.state') }}</span>
            <div class="flex flex-wrap gap-4">
              @for (state of states; track state) {
                <sa-selection type="radio" name="suggestionState" [radio]="state" [(ngModel)]="suggestionState" [show_error]="false" [attr.data-answer-state]="state">
                  {{ t('portal.suggestions.states.' + state) }}
                </sa-selection>
              }
            </div>
            <sa-control type="textarea" [rows]="3" name="reply" [(ngModel)]="reply" [label]="t('portal.suggestions.fields.reply')" [hint]="t('portal.suggestions.replyHint')" data-answer-reply></sa-control>
            @if (suggestionState === 'done') {
              <sa-control name="doneIn" [(ngModel)]="doneIn" [label]="t('portal.suggestions.fields.doneIn')" placeholder="1.0.15"></sa-control>
            }
            <sa-control type="textarea" [rows]="2" name="internalNote" [(ngModel)]="internalNote" [label]="t('portal.suggestions.fields.internalNote')" [hint]="t('portal.suggestions.internalHint')"></sa-control>
          </div>
        </div>
        <div modalFooter class="flex justify-end gap-2">
          <sa-btn (clicked)="dialogRef.close(false)">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" [loading]="saving()" (clicked)="save()" data-answer-save>{{ t('common.save') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class SuggestionAnswerModal {
  protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  protected readonly s = inject<SuggestionAnswerData>(DIALOG_DATA).suggestion;
  private readonly api = inject(SuggestionsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly states = SUGGESTION_STATES;
  protected suggestionState: SuggestionState = this.s.suggestionState;
  protected reply = this.s.reply ?? '';
  protected internalNote = this.s.internalNote ?? '';
  protected doneIn = this.s.doneIn ?? '';
  protected readonly saving = signal(false);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly loadingImage = signal(false);

  constructor() {
    this.destroyRef.onDestroy(() => {
      const url = this.imageUrl();
      if (url) URL.revokeObjectURL(url);
    });
  }

  protected showImage(): void {
    this.loadingImage.set(true);
    this.api
      .image(this.s._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          this.loadingImage.set(false);
          this.imageUrl.set(URL.createObjectURL(blob));
        },
        error: () => this.loadingImage.set(false),
      });
  }

  protected save(): void {
    this.saving.set(true);
    this.api
      .answer(this.s._id, { suggestionState: this.suggestionState, reply: this.reply.trim(), internalNote: this.internalNote.trim(), doneIn: this.doneIn.trim() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.dialogRef.close(true),
        error: () => this.saving.set(false),
      });
  }
}
