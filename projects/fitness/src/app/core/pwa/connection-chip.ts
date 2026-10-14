import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { TooltipDirective } from '@space/ui';

import { PwaService } from './pwa.service';

/**
 * The connection chip in the header.
 *
 * It answers two questions that are easy to confuse and expensive to get wrong
 * in an app that has to work in a gym basement:
 *
 *  - is there a network right now?
 *  - and does that matter — has the app finished caching itself?
 *
 * The second is the one that bites. Until the service worker has downloaded the
 * whole app and claimed the page, this is an ordinary website: pull the plug
 * and the next reload is a gateway error, with nothing on screen having
 * suggested otherwise. So the chip is amber while the copy is still being
 * prepared, and only settles to a plain "connected" once losing the network is
 * genuinely safe.
 *
 * The label collapses to the dot alone on a phone, where the header is already
 * carrying the page title.
 */
@Component({
  selector: 'app-connection-chip',
  imports: [TranslocoDirective, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <span
      *transloco="let t"
      class="flex h-9 shrink-0 items-center gap-2 rounded-lg border px-2.5 text-[13px] font-medium {{ styles() }}"
      role="status"
      [saTooltip]="t(tooltipKey())"
      saTooltipPosition="c"
    >
      <span class="relative flex size-2 shrink-0">
        <!-- The halo only pulses while something is in flight: a steady state
             should not keep asking for attention. -->
        @if (state() === 'preparing') {
          <span class="absolute inline-flex size-full animate-ping rounded-full opacity-60 {{ dot() }}"></span>
        }
        <span class="relative inline-flex size-2 rounded-full {{ dot() }}"></span>
      </span>

      <span class="hidden whitespace-nowrap sm:inline">{{ t(labelKey()) }}</span>
    </span>
  `,
})
export class ConnectionChip {
  private readonly pwa = inject(PwaService);

  protected readonly state = computed<'offline' | 'exposed' | 'preparing' | 'ready'>(() => {
    if (!this.pwa.online()) return 'offline';
    // Nothing to prepare where there is no worker at all (development, or a
    // browser without support) — claiming otherwise would be a permanent,
    // meaningless warning.
    if (!this.pwa.offlineSupported()) return 'ready';
    return this.pwa.offlineReady() ? 'ready' : 'preparing';
  });

  /** Offline BEFORE the copy was cached — the state that produces a 504. */
  private readonly stranded = computed(
    () => !this.pwa.online() && this.pwa.offlineSupported() && !this.pwa.offlineReady(),
  );

  protected readonly styles = computed(() => {
    if (this.stranded()) {
      return 'border-error-200 bg-error-50 text-error-700 dark:border-error-900 dark:bg-error-950 dark:text-error-200';
    }
    switch (this.state()) {
      case 'offline':
        return 'border-warning-200 bg-warning-50 text-warning-700 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200';
      case 'preparing':
        return 'border-edge bg-panel text-ink-secondary';
      default:
        return 'border-edge bg-panel text-ink-secondary';
    }
  });

  protected readonly dot = computed(() => {
    if (this.stranded()) return 'bg-error-500';
    switch (this.state()) {
      case 'offline':
        return 'bg-warning-500';
      case 'preparing':
        return 'bg-warning-400';
      default:
        return 'bg-success-500';
    }
  });

  protected readonly labelKey = computed(() =>
    this.pwa.online() ? 'fit.pwa.online' : 'fit.pwa.offlineShort',
  );

  protected readonly tooltipKey = computed(() => {
    if (this.stranded()) return 'fit.pwa.strandedHint';
    switch (this.state()) {
      case 'offline':
        return 'fit.pwa.offline';
      case 'preparing':
        return 'fit.pwa.preparingHint';
      default:
        return this.pwa.offlineSupported() ? 'fit.pwa.readyHint' : 'fit.pwa.onlineHint';
    }
  });
}
