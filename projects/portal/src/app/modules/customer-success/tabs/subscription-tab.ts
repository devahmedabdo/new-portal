import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Card, Loading } from '@space-ui/ui';

import { Id } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CsPlanFeature, CsSubscription } from '../data-access/customer-success.models';

/**
 * Subscription tab — what the client is on and what it costs.
 *
 * Read-only. Changing any of it goes through renew/upgrade, which is a
 * separate flow and still blocked on the receipt-upload question.
 */
@Component({
  selector: 'app-subscription-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Card, Badge, Alert, Loading],
  template: `
    <ng-container *transloco="let t">
      @if (loading()) {
        <sa-loading></sa-loading>
      } @else if (loadFailed()) {
        <sa-alert color="error" icon="circle-error">{{ t('errors.generic') }}</sa-alert>
      } @else if (plan(); as plan) {
        <sa-card [title]="t('hd.cs.subscription.title')" title_icon="calendar">
          <dl class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.fields.plan') }}</dt>
              <dd class="text-base">{{ plan.name || '—' }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.subscription.basePrice') }}</dt>
              <dd class="text-base">{{ plan.price ?? 0 }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.fields.expiresAt') }}</dt>
              <dd class="text-base">{{ plan.expire_at ? (plan.expire_at | date: 'yyyy-MM-dd') : '—' }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.subscription.grandTotal') }}</dt>
              <dd class="text-base font-semibold text-success-600 dark:text-success-400">{{ total() }}</dd>
            </div>
          </dl>

          @if (features().length) {
            <div class="mt-6 overflow-x-auto">
              <table class="w-full text-sm">
                <thead>
                  <tr class="border-b border-edge text-ink-secondary">
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.subscription.feature') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.subscription.unitPrice') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.subscription.count') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.subscription.lineTotal') }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (feature of features(); track feature.id) {
                    <tr class="border-b border-edge last:border-0">
                      <td class="px-3 py-2 text-ink">{{ feature.name || feature.module || '—' }}</td>
                      <td class="px-3 py-2 text-ink-secondary">{{ feature.amount ?? 0 }}</td>
                      <td class="px-3 py-2">
                        @if (feature.count === null) {
                          <!-- null is unlimited, not zero — the distinction is billable. -->
                          <sa-badge color="success">{{ t('hd.cs.subscription.unlimited') }}</sa-badge>
                        } @else {
                          <span class="text-ink-secondary">{{ feature.count }}</span>
                        }
                      </td>
                      <td class="px-3 py-2 text-ink-secondary">{{ lineTotal(feature) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </sa-card>
      }
    </ng-container>
  `,
})
export class SubscriptionTab {
  readonly registerId = input.required<Id>();

  private readonly api = inject(CustomerSuccessApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly plan = signal<CsSubscription | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  protected readonly features = computed<CsPlanFeature[]>(() => this.plan()?.features ?? []);

  /**
   * Base price plus every line.
   *
   * An unlimited feature (`count === null`) still bills once, which is why the
   * multiplier falls back to 1 rather than 0 — the legacy computed it the same
   * way, and treating null as zero would understate the total.
   */
  protected readonly total = computed(() => {
    const base = Number(this.plan()?.price ?? 0);
    return this.features().reduce((sum, f) => sum + this.lineTotal(f), base);
  });

  constructor() {
    // `registerId` is a required input, so the fetch waits for the first read.
    queueMicrotask(() => this.load());
  }

  protected lineTotal(feature: CsPlanFeature): number {
    return Number(feature.amount ?? 0) * (feature.count ?? 1);
  }

  private load(): void {
    this.api
      .subscription(this.registerId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (plan) => {
          this.plan.set(plan);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }
}
