import {
  ChangeDetectionStrategy,
  Component,
  Provider,
  inject,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { Btn,   TooltipDirective } from '@space-ui/ui';
import { provideToolbarItem } from '../toolbar/toolbar-items-provider';
import { DataTableProvider } from '../data-table-token';

/**
 * Refresh button — a toolbar item contributed by `provideDataTable`. Spins
 * while fetching; disabled while idle (autoLoad off, nothing fetched yet →
 * there's nothing to refresh until filters are applied).
 */
@Component({
  selector: 'app-refresh-item',
  host: { class: 'contents' },
  imports: [TranslocoDirective,  Btn, TooltipDirective],
  template: `
    <ng-container *transloco="let t">
      <sa-btn
      variant="edge"
        [saTooltip]="t('table.refresh')"
        [attr.aria-label]="t('table.refresh')"
        (clicked)="store.reload()"
        [loading]="store.fetching() && store.status() == 'loaded' "
        [loading_circles]="false"
        icon="reload"
      >
      </sa-btn>
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefreshItem {
  protected readonly store = inject(DataTableProvider);
}

/** Refresh capability: contributes the refresh toolbar button. */
export function provideRefresh(): Provider[] {
  return [provideToolbarItem(RefreshItem, 5)];
}
