import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService, localize } from '@space/core-translate';
import { Alert, Kpi, Option, Select } from '@space/ui';

import { AiUsage } from './data-access/ai.api';
import { AiState } from './ai.state';

/**
 * What the laboratory's AI used: requests and tokens over a period, by
 * connection and model, by day, and the latest requests — never what was asked.
 * The tokens are the providers' own counts; the bill is the provider's.
 */
@Component({
  selector: 'app-ai-usage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, DatePipe, Alert, Kpi, Option, Select],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4" data-ai-usage>
        <div class="flex flex-wrap items-end justify-between gap-3">
          <p class="text-sm text-ink-secondary">{{ t('lis.ai.usage.intro') }}</p>
          <div class="w-44">
            <sa-select [label]="t('lis.ai.usage.period')" [ngModel]="days()" (ngModelChange)="load($event)" [can_clear]="false">
              @for (d of periods; track d) {
                <sa-option [value]="d" [label]="t('lis.ai.usage.lastDays', { days: d })"></sa-option>
              }
            </sa-select>
          </div>
        </div>

        @if (failed()) {
          <sa-alert color="error">{{ t('lis.ai.usage.failed') }}</sa-alert>
        }
        @if (usage(); as u) {
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-ai-usage-totals>
            <sa-kpi icon="sparkles" [label]="t('lis.ai.usage.requests')" [value]="state.whole(u.totals.requests)"></sa-kpi>
            <sa-kpi icon="circle-error" [color]="u.totals.failed ? 'error' : 'neutral'" [label]="t('lis.ai.usage.failedRequests')" [value]="state.whole(u.totals.failed)"></sa-kpi>
            <sa-kpi icon="chart-up" [label]="t('lis.ai.usage.inputTokens')" [value]="state.whole(u.totals.inputTokens)"></sa-kpi>
            <sa-kpi icon="chart-up" [label]="t('lis.ai.usage.outputTokens')" [value]="state.whole(u.totals.outputTokens)"></sa-kpi>
          </div>

          @if (!u.totals.requests) {
            <sa-alert color="neutral" data-ai-usage-empty>{{ t('lis.ai.usage.empty') }}</sa-alert>
          } @else {
            <!-- Requests per day, as plain bars. -->
            <div class="rounded-2xl border border-edge bg-panel p-4">
              <div class="mb-2 text-sm font-medium">{{ t('lis.ai.usage.perDay') }}</div>
              <div class="flex h-28 items-end gap-1" data-ai-usage-days>
                @for (bar of bars(); track bar.day) {
                  <div class="flex-1 rounded-t bg-primary-500/80" [style.height.%]="bar.height" [title]="bar.day + ': ' + bar.requests"></div>
                }
              </div>
            </div>

            <div class="overflow-x-auto rounded-2xl border border-edge bg-panel">
              <table class="w-full min-w-[36rem] text-sm" data-ai-usage-by-connection>
                <thead class="text-xs text-ink-secondary">
                  <tr>
                    <th class="px-3 py-2 text-start font-medium">{{ t('lis.ai.usage.connection') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('lis.ai.usage.model') }}</th>
                    <th class="px-3 py-2 text-end font-medium">{{ t('lis.ai.usage.requests') }}</th>
                    <th class="px-3 py-2 text-end font-medium">{{ t('lis.ai.usage.failedRequests') }}</th>
                    <th class="px-3 py-2 text-end font-medium">{{ t('lis.ai.usage.inputTokens') }}</th>
                    <th class="px-3 py-2 text-end font-medium">{{ t('lis.ai.usage.outputTokens') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-edge">
                  @for (row of u.byConnection; track $index) {
                    <tr>
                      <td class="px-3 py-2">{{ row.connectionName ?? t('lis.ai.usage.removed') }} <span class="text-xs text-ink-secondary">· {{ row.providerName }}</span></td>
                      <td class="px-3 py-2"><bdi class="font-mono text-xs" dir="ltr">{{ row.model }}</bdi></td>
                      <td class="px-3 py-2 text-end">{{ state.whole(row.requests) }}</td>
                      <td class="px-3 py-2 text-end">{{ state.whole(row.failed) }}</td>
                      <td class="px-3 py-2 text-end">{{ state.whole(row.inputTokens) }}</td>
                      <td class="px-3 py-2 text-end">{{ state.whole(row.outputTokens) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="overflow-x-auto rounded-2xl border border-edge bg-panel">
              <div class="px-3 pt-3 text-sm font-medium">{{ t('lis.ai.usage.recent') }}</div>
              <table class="w-full min-w-[36rem] text-sm" data-ai-usage-recent>
                <tbody class="divide-y divide-edge">
                  @for (row of u.recent; track row._id) {
                    <tr>
                      <td class="px-3 py-2 whitespace-nowrap">{{ row.at | date: 'short' }}</td>
                      <td class="px-3 py-2">{{ purpose(row.purpose) }}</td>
                      <td class="px-3 py-2">{{ who(row.by) }}</td>
                      <td class="px-3 py-2"><bdi class="font-mono text-xs" dir="ltr">{{ row.model }}</bdi></td>
                      <td class="px-3 py-2">
                        @if (row.ok) {
                          <span class="text-success-600 dark:text-success-400">✓</span>
                        } @else {
                          <span class="text-error-600 dark:text-error-400">{{ state.reason(row.reason) }}</span>
                        }
                      </td>
                      <td class="px-3 py-2 text-end whitespace-nowrap">{{ state.whole(row.inputTokens + row.outputTokens) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </div>
    </ng-container>
  `,
})
export class AiUsageTab {
  protected readonly state = inject(AiState);
  private readonly lang = inject(LangService);

  protected readonly periods = [7, 30, 90];
  protected readonly days = signal(30);
  protected readonly usage = signal<AiUsage | null>(null);
  protected readonly failed = signal(false);

  protected readonly bars = computed(() => {
    const days = this.usage()?.byDay ?? [];
    const max = Math.max(1, ...days.map((d) => d.requests));
    return days.map((d) => ({ day: d.day, requests: d.requests, height: Math.max(2, (d.requests * 100) / max) }));
  });

  constructor() {
    this.load(30);
  }

  protected load(days: number | null): void {
    const n = days ?? 30;
    this.days.set(n);
    this.failed.set(false);
    this.state.api.usage(n).subscribe({
      next: (usage) => this.usage.set(usage),
      error: () => this.failed.set(true),
    });
  }

  /** `try` and `test` are words; a feature's own name is shown as it is. */
  protected purpose(purpose: string): string {
    return purpose === 'try' || purpose === 'test' ? this.state.word(`lis.ai.usage.purposes.${purpose}`) : purpose;
  }

  protected who(by: AiUsage['recent'][number]['by']): string {
    if (!by) return '—';
    const name = typeof by.name === 'string' ? by.name : by.name ? localize(by.name, this.lang.lang()) : '';
    return name || by.username || '—';
  }
}
