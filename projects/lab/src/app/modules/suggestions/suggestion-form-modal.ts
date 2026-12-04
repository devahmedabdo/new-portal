import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, Icon, SaControl, Selection } from '@space/ui';
import { ModalShell } from '@space/ui-modal';

import { shrinkPhoto } from '../patient-access/home-visit/home-visit.helpers';
import { SUGGESTION_KINDS, Suggestion, SuggestionInput, SuggestionKind, SuggestionsApi } from './data-access/suggestions.api';

export interface SuggestionFormData {
  /** Absent: a new suggestion. */
  suggestion?: Suggestion;
}

/**
 * A suggestion to the platform — what it is (a new feature, an improvement, a
 * problem), in a line and in detail, where in the app, and a screenshot when a
 * picture says it better. The screenshot is shrunk here (1280 px) before it is
 * sent, as a home visit's prescription is.
 */
@Component({
  selector: 'app-suggestion-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Icon, SaControl, Selection, FormsModule],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t(editing ? 'lis.suggestions.editTitle' : 'lis.suggestions.newTitle')" size="md" variant="top">
        <div class="grid gap-4" data-suggestion-form>
          <div>
            <span class="mb-2 block text-sm text-ink">{{ t('lis.suggestions.fields.kind') }}</span>
            <div class="flex flex-wrap gap-4">
              @for (k of kinds; track k) {
                <sa-selection type="radio" name="kind" [radio]="k" [(ngModel)]="kind" [show_error]="false" [attr.data-kind]="k">
                  {{ t('lis.suggestions.kinds.' + k) }}
                </sa-selection>
              }
            </div>
          </div>
          <sa-control name="title" [(ngModel)]="title" [required]="true" [label]="t('lis.suggestions.fields.title')"
            [placeholder]="t('lis.suggestions.placeholders.' + kind)" data-suggestion-title></sa-control>
          <sa-control type="textarea" [rows]="5" name="details" [(ngModel)]="details" [required]="true"
            [label]="t('lis.suggestions.fields.details')" [placeholder]="t('lis.suggestions.placeholders.details')" data-suggestion-details></sa-control>
          <sa-control name="area" [(ngModel)]="area" [label]="t('lis.suggestions.fields.area')" [placeholder]="t('lis.suggestions.placeholders.area')"></sa-control>

          <div class="grid gap-2">
            <span class="text-sm text-ink">{{ t('lis.suggestions.fields.image') }}</span>
            <input #picker type="file" accept="image/*" class="hidden" (change)="pick($event)" />
            @if (image()) {
              <div class="flex items-start gap-3">
                <img [src]="image()" alt="" class="max-h-40 rounded-lg border border-edge" data-suggestion-image />
                <sa-btn variant="" color="error" icon="delete" (clicked)="image.set(null)">{{ t('lis.suggestions.removeImage') }}</sa-btn>
              </div>
            } @else if (keepsImage()) {
              <div class="flex items-center gap-3 text-sm text-ink-secondary">
                <sa-icon icon="image" [size]="18"></sa-icon> {{ t('lis.suggestions.hasImage') }}
                <sa-btn variant="" color="error" icon="delete" (clicked)="keepsImage.set(false); image.set(null); imageChanged = true">{{ t('lis.suggestions.removeImage') }}</sa-btn>
              </div>
            } @else {
              <div><sa-btn icon="image" [loading]="shrinking()" (clicked)="picker.click()" data-suggestion-pick>{{ t('lis.suggestions.addImage') }}</sa-btn></div>
            }
          </div>
        </div>
        <div modalFooter class="flex justify-end gap-2">
          <sa-btn (clicked)="dialogRef.close(null)">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" icon="check-mark" [loading]="saving()" [disabled]="!ready()" (clicked)="save()" data-suggestion-save>
            {{ t(editing ? 'common.save' : 'lis.suggestions.send') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class SuggestionFormModal {
  protected readonly dialogRef = inject<DialogRef<Suggestion | null>>(DialogRef);
  private readonly data = inject<SuggestionFormData>(DIALOG_DATA, { optional: true }) ?? {};
  private readonly api = inject(SuggestionsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly kinds = SUGGESTION_KINDS;
  protected readonly editing = !!this.data.suggestion;
  protected kind: SuggestionKind = this.data.suggestion?.kind ?? 'feature';
  protected title = this.data.suggestion?.title ?? '';
  protected details = this.data.suggestion?.details ?? '';
  protected area = this.data.suggestion?.area ?? '';
  /** A NEW screenshot, as a data URL. */
  protected readonly image = signal<string | null>(null);
  /** The screenshot it already has, kept unless taken away. */
  protected readonly keepsImage = signal(!!this.data.suggestion?.hasImage);
  protected imageChanged = false;
  protected readonly shrinking = signal(false);
  protected readonly saving = signal(false);

  protected ready(): boolean {
    return this.title.trim().length >= 3 && this.details.trim().length >= 3;
  }

  protected async pick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.shrinking.set(true);
    try {
      this.image.set(await shrinkPhoto(file, 1280, 0.8));
      this.keepsImage.set(false);
      this.imageChanged = true;
    } finally {
      this.shrinking.set(false);
    }
  }

  protected save(): void {
    if (!this.ready() || this.saving()) return;
    const body: SuggestionInput = { kind: this.kind, title: this.title.trim(), details: this.details.trim(), area: this.area.trim() };
    if (!this.editing || this.imageChanged) body.image = this.image();
    this.saving.set(true);
    const call = this.editing ? this.api.update(this.data.suggestion!._id, body) : this.api.create(body);
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: () => this.saving.set(false),
    });
  }
}
