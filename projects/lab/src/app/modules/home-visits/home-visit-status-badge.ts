import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { HomeVisitStatus } from './data-access/home-visits.models';

const TONES: Record<HomeVisitStatus, string> = {
  new: 'bg-warning-50 text-warning-800 ring-warning-200 dark:bg-warning-950/50 dark:text-warning-200 dark:ring-warning-800',
  confirmed: 'bg-success-50 text-success-800 ring-success-200 dark:bg-success-950/50 dark:text-success-200 dark:ring-success-800',
  done: 'bg-primary-50 text-primary-800 ring-primary-200 dark:bg-primary-950/50 dark:text-primary-200 dark:ring-primary-800',
  cancelled: 'bg-panel-secondary text-ink-secondary ring-panel-active',
};

/** Where a home-visit request stands: new (waiting for a call), confirmed, done, cancelled. */
@Component({
  selector: 'app-home-visit-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective],
  template: `
    <span *transloco="let t" class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset" [class]="tone()"
      [attr.data-home-visit-status]="status()">
      @if (status() === 'new') {
        <span class="size-1.5 animate-pulse rounded-full bg-warning-500"></span>
      }
      {{ t('lis.homeVisits.status.' + status()) }}
    </span>
  `,
})
export class HomeVisitStatusBadge {
  readonly status = input.required<HomeVisitStatus>();
  protected readonly tone = computed(() => TONES[this.status()] ?? TONES.cancelled);
}
