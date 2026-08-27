import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space-ui/ui';

/**
 * The active/inactive badge every settings resource shares.
 *
 * The API sends `status` as 1/0 on users, roles, sections and alerts alike, so
 * this is one component rather than four — the same value never reads
 * differently on two screens.
 */
@Component({
  selector: 'app-record-status-badge',
  imports: [Badge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (value() != null) {
      <sa-badge [color]="color()" [full_rounded]="true">
        {{ (value() ? 'hd.settings.status.active' : 'hd.settings.status.inactive') | transloco }}
      </sa-badge>
    } @else {
      <span class="text-ink-muted">—</span>
    }
  `,
})
export class RecordStatusBadge {
  readonly value = input<number | boolean | null | undefined>();

  protected readonly color = computed<Color>(() => (this.value() ? 'success' : 'neutral'));
}
