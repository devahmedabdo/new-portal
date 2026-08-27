import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space-ui/ui';

/**
 * One badge for a ticket's status or priority, so the same value never reads
 * differently on the list and the detail page. `kind` picks the colour map;
 * the label comes from `hd.tickets.<kind>.<value>`.
 *
 * The API sends these as numbers, and the numbers are the identity — see
 * `tickets.models.ts` for the enums.
 */
export type TicketBadgeKind = 'status' | 'priority';

const COLOR_MAPS: Record<TicketBadgeKind, Record<number, Color>> = {
  // 1 new · 2 in progress · 3 resolved · 4 awaiting review · 5 completed · 6 cancelled
  status: { 1: 'success', 2: 'warning', 3: 'primary', 4: 'secondary', 5: 'primary', 6: 'neutral' },
  // 1 critical · 2 high · 3 medium · 4 low
  priority: { 1: 'error', 2: 'warning', 3: 'secondary', 4: 'neutral' },
};

@Component({
  selector: 'app-ticket-badge',
  imports: [Badge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (value() != null) {
      <sa-badge [color]="color()" [full_rounded]="true">
        {{ 'hd.tickets.' + kind() + '.' + value() | transloco }}
      </sa-badge>
    } @else {
      <span class="text-ink-muted">—</span>
    }
  `,
})
export class TicketBadge {
  readonly kind = input.required<TicketBadgeKind>();
  readonly value = input<number | null | undefined>();

  protected readonly color = computed<Color>(
    () => COLOR_MAPS[this.kind()][Number(this.value())] ?? 'neutral',
  );
}
