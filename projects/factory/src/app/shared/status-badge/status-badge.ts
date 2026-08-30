import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space-ui/ui';

/**
 * One badge for every ERP record state, so the same state never reads
 * differently on two screens. The label comes from `factory.<kind>.<value>` in
 * the translation bundle.
 *
 * The two kinds are deliberately separate, because the two fields behind them
 * are — and both can be true of one record at the same time:
 *
 *  - `entity`  the soft-delete lifecycle (`status`): whether the record exists
 *              at all. A deleted record is hidden from every normal list.
 *  - `usable`  the `isActive` flag: whether the record may still be CHOSEN.
 *              A retired unit or category drops out of the pickers while every
 *              record that already references it keeps working, and its history
 *              stays readable.
 *
 * A retired unit is still an `active` record — which is exactly why one badge
 * cannot serve them both. `status` is a lifecycle, not a presence indicator.
 *
 * When the operational modules land they will bring their own state machines
 * (a work order, a purchase order), and those get their own kinds rather than
 * being folded into these.
 */
export type StatusKind = 'entity' | 'usable';

const COLOR_MAPS: Record<StatusKind, Record<string, Color>> = {
  entity: { active: 'success', inactive: 'neutral', deleted: 'error' },
  usable: { true: 'success', false: 'neutral' },
};

@Component({
  selector: 'app-status-badge',
  imports: [Badge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (value(); as status) {
      <sa-badge [color]="color()" [full_rounded]="true">
        {{ 'factory.' + kind() + '.' + status | transloco }}
      </sa-badge>
    } @else {
      <span class="text-neutral-400">—</span>
    }
  `,
})
export class StatusBadge {
  readonly kind = input.required<StatusKind>();
  readonly value = input<string | null | undefined>();

  protected readonly color = computed<Color>(
    () => COLOR_MAPS[this.kind()][String(this.value())] ?? 'neutral',
  );
}
