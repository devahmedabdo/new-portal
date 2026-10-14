import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space/ui';

/**
 * One badge for every portal state, so the same state never reads differently on
 * two screens. `kind` picks the colour map; the label comes from
 * `portal.<kind>.<value>` in the translation bundle.
 *
 * The kinds are deliberately separate because the underlying fields are, and
 * three of them can be true of one laboratory at the same time:
 *
 *  - `entity`       the soft-delete lifecycle (`status`)
 *  - `activation`   the tenant's `isActive` switch — the operator kill switch
 *                   that blocks its users from logging in
 *  - `subscription` the billing lifecycle. Only `suspended` refuses a login;
 *                   `expired` degrades the lab to read-only and never hides a
 *                   clinical record
 *  - `payment`      a platform invoice. Confirming a `pending` one is what
 *                   actually moves a subscription period
 *
 * A suspended lab is still an `active` record, and an expired subscription is
 * still a `live` tenant — which is exactly why one badge cannot serve them all.
 */
export type StatusKind = 'entity' | 'activation' | 'subscription' | 'payment';

const COLOR_MAPS: Record<StatusKind, Record<string, Color>> = {
  entity: { active: 'success', inactive: 'neutral', deleted: 'error' },
  activation: { live: 'success', suspended: 'warning' },
  subscription: {
    trial: 'primary',
    active: 'success',
    grace: 'warning',
    expired: 'error',
    suspended: 'error',
  },
  payment: { pending: 'warning', paid: 'success', cancelled: 'neutral' },
};

@Component({
  selector: 'app-status-badge',
  imports: [Badge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (value(); as status) {
      <sa-badge [color]="color()" [full_rounded]="true">
        {{ 'portal.' + kind() + '.' + status | transloco }}
      </sa-badge>
    } @else {
      <span class="text-ink-muted">—</span>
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
