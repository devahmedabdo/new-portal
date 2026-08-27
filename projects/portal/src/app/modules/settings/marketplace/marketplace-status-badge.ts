import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space-ui/ui';

import { MARKETPLACE_STATUS_COLOR, MarketplaceStatus } from '../data-access/settings.models';

/**
 * The review-state badge, shared by the list, the detail panel and the history
 * table — the same number must never read differently on two of them.
 */
@Component({
  selector: 'app-marketplace-status-badge',
  imports: [Badge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (value(); as status) {
      <sa-badge [color]="color()" [full_rounded]="true">
        {{ 'hd.settings.marketplace.status.' + status | transloco }}
      </sa-badge>
    } @else {
      <span class="text-ink-muted">—</span>
    }
  `,
})
export class MarketplaceStatusBadge {
  readonly value = input<MarketplaceStatus | null | undefined>();

  protected readonly color = computed<Color>(() => {
    const status = this.value();
    return ((status && MARKETPLACE_STATUS_COLOR[status]) ?? 'neutral') as Color;
  });
}
