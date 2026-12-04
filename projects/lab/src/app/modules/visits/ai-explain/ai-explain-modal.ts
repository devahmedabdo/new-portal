import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Loading, ToastService } from '@space/ui';
import { Subscription } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { AI_REASONS, AiApi, AiExplanation } from '../../ai/data-access/ai.api';
import { copyText } from '../../patient-access/shared/copy-text';
import { AiTextBlock, aiTextBlocks } from './ai-text';

export interface AiExplainModalData {
  visitId: ObjectId;
  code: string;
}

/**
 * A visit's results explained by the laboratory's own AI (the owner, 2026-12-03:
 * «زرار يفسر النتيجه بال ai للمستخدم»), from the visit's menu beside the job order.
 *
 * Asks as it opens; «again» asks once more. The answer is WRITTEN AS IT COMES
 * (2026-12-03: «يكتب بدل ما استني كل الرساله») — `explainVisitStream`, which asks
 * an older server the plain way. It is drawn from its own
 * text — headings, bullets and bold, never HTML. Only the patient's sex and age go
 * with the results (the server's `report-ai.ts`), which the dialog says.
 */
@Component({
  selector: 'app-ai-explain-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, ModalShell, Alert, Btn, Loading],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.aiExplain.title')" [subtitle]="data.code" size="lg" variant="top">
        <div class="grid gap-3" data-ai-explain>
          <p class="text-xs text-ink-secondary">{{ t('lis.visits.aiExplain.privacy') }}</p>

          @if (asking() && !written()) {
            <sa-loading classes="h-48"></sa-loading>
          } @else if (failure(); as reason) {
            <sa-alert color="warning" data-ai-explain-failed>{{ failureText(reason) }}</sa-alert>
            @if (reason === 'no-connection' && canSetUp) {
              <div>
                <a routerLink="/ai" class="text-sm font-medium text-primary-600 underline dark:text-primary-400" (click)="close()">
                  {{ t('lis.visits.aiExplain.setUp') }}
                </a>
              </div>
            }
          } @else if (written()) {
            <article class="grid gap-2 rounded-xl border border-edge bg-panel-secondary p-4 text-sm leading-7 text-ink" dir="auto" data-ai-explain-answer>
              @for (block of blocks(); track $index) {
                @switch (block.kind) {
                  @case ('heading') {
                    <h3 class="mt-1 text-base font-bold">
                      @for (part of block.parts; track $index) {<span [class.font-bold]="part.bold">{{ part.text }}</span>}
                    </h3>
                  }
                  @case ('bullet') {
                    <div class="flex gap-2 ps-1">
                      <span aria-hidden="true">•</span>
                      <span>@for (part of block.parts; track $index) {<span [class.font-semibold]="part.bold">{{ part.text }}</span>}</span>
                    </div>
                  }
                  @default {
                    <p>@for (part of block.parts; track $index) {<span [class.font-semibold]="part.bold">{{ part.text }}</span>}</p>
                  }
                }
              }
              @if (asking()) {
                <!-- Still being written. -->
                <span class="animate-pulse text-ink-secondary" aria-hidden="true" data-ai-explain-writing>▍</span>
              }
            </article>
            @if (answer(); as a) {
              <p class="text-xs text-ink-secondary" data-ai-explain-meta>
                {{ t('lis.visits.aiExplain.by', { name: a.connection.name }) }} · <bdi dir="ltr">{{ a.model }}</bdi>
              </p>
              <sa-alert color="neutral">{{ t('lis.visits.aiExplain.notDiagnosis') }}</sa-alert>
            } @else {
              <p class="text-xs text-ink-secondary" data-ai-explain-progress>{{ t('lis.visits.aiExplain.writing') }}</p>
            }
          }
        </div>

        <div modalFooter class="flex flex-wrap gap-2">
          <sa-btn (clicked)="close()">{{ t('lis.visits.aiExplain.close') }}</sa-btn>
          <sa-btn icon="reload" [disabled]="asking()" (clicked)="ask()" data-ai-explain-again>{{ t('lis.visits.aiExplain.again') }}</sa-btn>
          @if (answer()) {
            <sa-btn variant="primary" icon="copy" (clicked)="copy()" data-ai-explain-copy>{{ t('lis.visits.aiExplain.copy') }}</sa-btn>
          }
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class AiExplainModal {
  protected readonly data = inject<AiExplainModalData>(DIALOG_DATA);
  private readonly api = inject(AiApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  /** Whoever may set the AI up is offered the way there when there is none. */
  protected readonly canSetUp = inject(PermissionsService).has(PERM.aiUpdate);
  /** From the question until the answer is finished — the first words included. */
  protected readonly asking = signal(false);
  /** The finished answer: what «copy» copies and the line under it names. */
  protected readonly answer = signal<AiExplanation | null>(null);
  /** What is written so far — shown as it grows (2026-12-03), then the finished answer. */
  protected readonly written = signal('');
  protected readonly blocks = computed<AiTextBlock[]>(() => aiTextBlocks(this.written()));
  protected readonly failure = signal<string | null>(null);
  private failureDetail = '';
  private running?: Subscription;

  constructor() {
    this.ask();
    inject(DestroyRef).onDestroy(() => this.running?.unsubscribe());
  }

  protected ask(): void {
    if (this.asking()) return;
    this.asking.set(true);
    this.failure.set(null);
    this.answer.set(null);
    this.written.set('');
    this.running = this.api.explainVisitStream(this.data.visitId).subscribe({
      next: (event) => {
        if (event.kind === 'text') {
          this.written.set(event.text);
          return;
        }
        this.asking.set(false);
        const result = event.outcome;
        if (result.ok) {
          this.answer.set(result);
          this.written.set(result.text);
        } else {
          // Words already written stay in view only when nothing went wrong: a failed answer is not shown half.
          this.written.set('');
          this.failureDetail = result.detail ?? '';
          this.failure.set(result.reason);
        }
      },
      // An HTTP failure (no permission, offline) is shown by the app's own handling; leave the dialog usable.
      error: () => {
        this.asking.set(false);
        this.written.set('');
        this.failureDetail = '';
        this.failure.set('bad-response');
      },
    });
  }

  protected failureText(reason: string): string {
    if (reason === 'no-results') return this.transloco.translate('lis.visits.aiExplain.noResults');
    const known = (AI_REASONS as readonly string[]).includes(reason) ? reason : 'bad-response';
    const words = this.transloco.translate(`lis.ai.reasons.${known}`);
    return this.failureDetail ? `${words} — ${this.failureDetail}` : words;
  }

  protected async copy(): Promise<void> {
    const text = this.answer()?.text ?? '';
    const ok = await copyText(text);
    this.toaster.show({
      message: this.transloco.translate(ok ? 'lis.visits.aiExplain.copied' : 'common.error'),
      icon: ok ? 'circle-check' : 'circle-error',
      type: ok ? 'success' : 'error',
    });
  }

  protected close(): void {
    this.dialogRef.close();
  }
}
