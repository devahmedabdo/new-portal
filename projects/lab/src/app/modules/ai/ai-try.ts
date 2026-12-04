import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Card, Option, SaControl, Select } from '@space/ui';

import { AiAnswer } from './data-access/ai.api';
import { AiState } from './ai.state';

/**
 * One question through the gateway, as any AI feature asks: the chosen (or
 * default) connection, the laboratory's preferences. What it is for: seeing a
 * new key work, and how the preferences read, before anything depends on them.
 * Nothing asked here is kept — only a usage row, without the words.
 */
@Component({
  selector: 'app-ai-try',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, Alert, Btn, Card, Option, SaControl, Select],
  template: `
    <ng-container *transloco="let t">
      <sa-card class="block" [title]="t('lis.ai.tabs.try')" [description]="t('lis.ai.try.intro')" data-ai-try>
      <div class="grid gap-4">
        @if (!state.usable().length) {
          <sa-alert color="warning" data-ai-try-none>{{ t('lis.ai.try.none') }}</sa-alert>
        } @else {
          <sa-select [label]="t('lis.ai.try.connection')" [ngModel]="connection()" (ngModelChange)="connection.set($event ?? null)" [placeholder]="t('lis.ai.try.useDefault')">
            @for (c of state.usable(); track c._id) {
              <sa-option [value]="c._id" [label]="c.name + ' — ' + c.model"></sa-option>
            }
          </sa-select>
          <sa-control type="textarea" [rows]="4" [maxLength]="8000" [label]="t('lis.ai.try.prompt')" [placeholder]="t('lis.ai.try.example')"
            [ngModel]="prompt()" (ngModelChange)="prompt.set($event ?? '')" data-ai-prompt></sa-control>
          <div>
            <sa-btn variant="primary" icon="play" [loading]="asking()" [disabled]="!prompt().trim()" (clicked)="ask()" data-ai-ask>{{ t('lis.ai.try.ask') }}</sa-btn>
          </div>

          @if (failure(); as f) {
            <sa-alert color="error" data-ai-try-failed>{{ f }}</sa-alert>
          }
          @if (written()) {
            <div class="grid gap-2 rounded-xl border border-edge bg-panel-secondary p-4" data-ai-answer>
              <!-- Written as it comes (2026-12-03); the line under it once it is finished. -->
              <div class="whitespace-pre-wrap text-sm leading-7 text-ink" dir="auto">{{ written() }}@if (asking()) {<span class="animate-pulse text-ink-secondary" aria-hidden="true">▍</span>}</div>
              @if (answer(); as a) {
                <div class="flex flex-wrap gap-x-4 gap-y-1 border-t border-edge pt-2 text-xs text-ink-secondary" data-ai-answer-meta>
                  <span>{{ a.connection.name }} · <bdi dir="ltr">{{ a.model }}</bdi></span>
                  <span>{{ t('lis.ai.try.tokens', { input: state.whole(a.inputTokens), output: state.whole(a.outputTokens) }) }}</span>
                  <span>{{ t('lis.ai.try.seconds', { seconds: seconds() }) }}</span>
                </div>
              }
            </div>
          }
        }
      </div>
      </sa-card>
    </ng-container>
  `,
})
export class AiTry {
  protected readonly state = inject(AiState);

  protected readonly connection = signal<string | null>(null);
  protected readonly prompt = signal('');
  protected readonly asking = signal(false);
  protected readonly answer = signal<AiAnswer | null>(null);
  /** What is written so far; the finished answer's text once it is done. */
  protected readonly written = signal('');
  protected readonly failure = signal('');
  protected readonly seconds = computed(() => ((this.answer()?.latencyMs ?? 0) / 1000).toFixed(1));

  protected ask(): void {
    const prompt = this.prompt().trim();
    if (!prompt || this.asking()) return;
    this.asking.set(true);
    this.failure.set('');
    this.answer.set(null);
    this.written.set('');
    this.state.api.askStream(prompt, this.connection()).subscribe({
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
          this.written.set('');
          this.failure.set(this.state.reason(result.reason, result.detail));
        }
      },
      error: () => this.asking.set(false),
    });
  }
}
