import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space-ui/ui';
import { EmptyStateTone, EmptyStateView } from '../empty-state/empty-state.provider';

 
@Component({
  selector: 'app-loading-state',
  imports: [TranslocoDirective],
  template: `
    <div class="flex min-h-40 items-center justify-center gap-3 p-8" *transloco="let t">
      <span
        class="h-5 w-5 animate-spin rounded-full border-2 border-edge border-t-brand"
      ></span>
      <span class="text-sm text-ink-secondary">{{ t('common.loading') }}</span>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadingState {}

/**
 * No-rows state. Two modes:
 *  - `view` bound (the data-table's resolved empty-state config): the rich
 *    layout — illustration, optional badge, title, description and action
 *    buttons.
 *  - no `view`: the bare line (legacy `title`/`hint` inputs), so standalone
 *    `<app-empty-state />` usages keep working.
 */
@Component({
  selector: 'app-empty-state',
  imports: [TranslocoDirective, Icon],
  templateUrl: './empty-state.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmptyState {
  /** Resolved empty-state config — drives the rich layout when present. */
  readonly view = input<EmptyStateView| null>(null);
  /** Legacy bare-line title (used only without `view`). */
  readonly title = input<string>('');
  /** Legacy bare-line hint (used only without `view`). */
  readonly hint = input<string>('');

  /** Pill tone → Tailwind classes. */
  protected toneClass(tone: EmptyStateTone | undefined): string {
    switch (tone) {
      case 'success':
        return 'bg-success-light text-success-text';
      case 'warning':
        return 'bg-warning-light text-warning-text';
      case 'neutral':
        return 'bg-panel-secondary text-ink-secondary';
      default:
        return 'bg-brand-light text-brand';
    }
  }
}

/**
 * Server / load error state (5xx, network, anything the page couldn't fetch).
 * The illustrated, app-wide error card: a "server down" illustration, a title,
 * a description (the server's message when one is passed, else generic copy)
 * and a retry button. Drop it anywhere a fetch can fail — `<app-error-state
 * (retry)="reload()" />` — not just the data table; bind `[message]` to surface
 * a specific server message and `[title]` to override the heading.
 */
@Component({
  selector: 'app-error-state',
  imports: [TranslocoDirective, Icon],
  templateUrl: './error-state.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ErrorState {
  /** Server message shown as the description; falls back to generic copy. */
  readonly message = input<string>('');
  /** Heading override; falls back to a generic "Something went wrong". */
  readonly title = input<string>('');
  readonly retry = output<void>();
}
