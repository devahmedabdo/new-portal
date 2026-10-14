/**
 * The update prompt.
 *
 * It is deliberately quiet: a bar at the bottom of the shell that can be
 * dismissed, because someone logging a meal must not be interrupted by
 * a version number. Connection state is not here — it lives in the header's
 * connection chip, where it is glanceable without taking a strip of the page.
 */
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, Icon } from '@space/ui';

import { PwaService } from './pwa.service';

@Component({
  selector: 'app-pwa-status',
  imports: [TranslocoDirective, Icon, Btn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (pwa.updateReady() && !dismissed()) {
        <div
          class="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-[min(32rem,calc(100%-1.5rem))] items-center gap-3 rounded-xl border border-edge bg-panel p-3 shadow-lg"
          animate.enter="fade-enter"
        >
          <span
            class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand"
          >
            <sa-icon icon="cloud-download" [size]="20"></sa-icon>
          </span>
          <div class="min-w-0 grow">
            <p class="text-sm font-medium text-ink">{{ t('fit.pwa.updateTitle') }}</p>
            <p class="truncate text-xs text-ink-secondary">{{ t('fit.pwa.updateHint') }}</p>
          </div>
          <sa-btn variant="" (clicked)="dismissed.set(true)">{{ t('fit.pwa.later') }}</sa-btn>
          <sa-btn variant="primary" color="success" (clicked)="pwa.applyUpdate()">
            {{ t('fit.pwa.update') }}
          </sa-btn>
        </div>
      }
    </ng-container>
  `,
})
export class PwaStatus {
  protected readonly pwa = inject(PwaService);
  /** Dismissal lasts for this session only — the update is still waiting. */
  protected readonly dismissed = signal(false);
}
