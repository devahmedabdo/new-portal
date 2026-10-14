import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, SaControl } from '@space/ui';

import { AI_KEY_URL, AiErrorKey, AiEstimateError, AiNutritionService } from '../core/ai/ai-nutrition.service';
import { Macros } from '../core/models';

/**
 * The "estimate with AI" button — one component for every place that has it,
 * so the food form and the hand-typed meal line cannot drift apart.
 *
 * It is always shown. Without a key, the first tap opens the key field right
 * here — "paste it once, then estimate" — rather than sending the user off to
 * the profile in the middle of adding a food. The key is still stored only on
 * the device (see AiNutritionService).
 */
@Component({
  selector: 'app-ai-estimate',
  imports: [TranslocoDirective, ReactiveFormsModule, Btn, SaControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="grid gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <sa-btn
          icon="sparkles" class="w-full" classes="w-full"
          variant="semi-primary"
          color="success"
          [loading]="busy()"
          [disabled]="!food().trim() || busy()"
          (clicked)="run()"
        >
          {{ t('fit.ai.estimate') }}
        </sa-btn>
        @if (hint()) {
          <span class="text-xs text-ink-secondary">{{ hint() }}</span>
        }
      </div>

      @if (askKey()) {
        <div class="grid gap-2 rounded-xl border border-edge bg-panel-secondary p-3">
          <p class="text-xs text-ink-secondary">{{ t('fit.ai.needKey') }}</p>
          <sa-control type="password" [formControl]="keyControl" [label]="t('fit.ai.keyLabel')"></sa-control>
          <div class="flex flex-wrap items-center gap-3">
            <sa-btn variant="primary" color="success" icon="sparkles" [disabled]="!keyControl.value.trim()" (clicked)="saveKeyAndRun()">
              {{ t('fit.ai.saveAndEstimate') }}
            </sa-btn>
            <a class="text-sm font-medium text-brand" [href]="keyUrl" target="_blank" rel="noopener noreferrer">{{ t('fit.ai.getKey') }}</a>
          </div>
          <p class="text-[11px] text-ink-muted">{{ t('fit.ai.keyNote') }}</p>
        </div>
      }

      @if (error(); as reason) {
        <p class="text-xs text-error-600 dark:text-error-400" role="alert">{{ t('fit.ai.errors.' + reason) }}</p>
      } @else if (done()) {
        <p class="text-xs text-ink-secondary">{{ t('fit.ai.estimated') }}</p>
      }
    </div>
  `,
})
export class AiEstimate {
  /** What to estimate — "طبق كشري", "protein bar". */
  readonly food = input.required<string>();
  /** How much of it — "one serving, as described", "100 grams". */
  readonly amount = input.required<string>();
  /** A line of guidance beside the button; translated by the caller. */
  readonly hint = input<string>('');

  readonly estimated = output<Macros>();

  private readonly ai = inject(AiNutritionService);
  protected readonly keyUrl = AI_KEY_URL;
  protected readonly keyControl = new FormControl('', { nonNullable: true });

  protected readonly busy = signal(false);
  protected readonly error = signal<AiErrorKey | null>(null);
  protected readonly done = signal(false);
  protected readonly askKey = signal(false);

  protected async run(): Promise<void> {
    const food = this.food().trim();
    if (!food || this.busy()) return;
    if (!this.ai.hasKey()) {
      this.askKey.set(true);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.done.set(false);
    try {
      this.estimated.emit(await this.ai.estimate(food, this.amount()));
      this.done.set(true);
    } catch (error) {
      this.error.set(error instanceof AiEstimateError ? error.key : 'failed');
      // A rejected key is re-entered right here.
      if (error instanceof AiEstimateError && (error.key === 'badKey' || error.key === 'noKey')) {
        this.ai.clearKey();
        this.askKey.set(true);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected saveKeyAndRun(): void {
    const key = this.keyControl.value.trim();
    if (!key) return;
    this.ai.saveKey(key);
    this.keyControl.reset('');
    this.askKey.set(false);
    void this.run();
  }
}
