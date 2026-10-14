import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Icon } from '@space/ui';

import { WhatsappDeliveryStatus } from '../data-access/whatsapp.models';

/**
 * The sprite icon for each delivery state — WhatsApp's own ticks (FRONTEND.md §4).
 * `check-mark` and `double-check` are `dir="ltr"` in the sprite, so the ticks
 * never mirror in Arabic.
 */
export const DELIVERY_STATUS_ICON: Record<WhatsappDeliveryStatus, string> = {
  queued: 'clock',
  sent: 'check-mark',
  delivered: 'double-check',
  read: 'double-check',
  played: 'double-check',
  failed: 'triangle-info',
  cancelled: 'unavailable',
  revoked: 'delete',
};

/**
 * The icon's colour. Grey ticks until read, BLUE ticks once read — the
 * palette's `success` scale holds the blue values (see space-ui `tokens.css`),
 * which is the one place in this app that fact is wanted.
 */
export const DELIVERY_STATUS_TONE: Record<WhatsappDeliveryStatus, string> = {
  queued: 'text-ink-secondary',
  sent: 'text-ink-secondary',
  delivered: 'text-ink-secondary',
  read: 'text-success-500 dark:text-success-400',
  played: 'text-success-500 dark:text-success-400',
  failed: 'text-error-500 dark:text-error-400',
  cancelled: 'text-ink-muted',
  revoked: 'text-ink-muted',
};

/**
 * Did it arrive? One send's delivery state — the ✓ / ✓✓ / blue ✓✓ trail.
 *
 *   <app-whatsapp-delivery-status [status]="row.deliveryStatus" />
 *   <app-whatsapp-delivery-status [status]="latest.deliveryStatus" [compact]="true" />
 *
 * The label is `lis.whatsapp.status.<status>`. `compact` draws the icon alone,
 * for a badge beside a visit, with the label kept as the tooltip and for
 * screen readers. A missing status draws a dash; one the server adds later
 * draws its raw key rather than nothing.
 *
 * Presentational only: it does not know about a failed row's `error` or a
 * resend — the trail around it does.
 */
@Component({
  selector: 'app-whatsapp-delivery-status',
  imports: [Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex align-middle' },
  template: `
    @if (status(); as current) {
      @let label = 'lis.whatsapp.status.' + current | transloco;
      <span
        class="inline-flex items-center gap-1 whitespace-nowrap"
        [attr.title]="compact() ? label : null"
        [attr.data-status]="current"
      >
        <sa-icon [icon]="icon()" [size]="16" [class]="tone()"></sa-icon>
        @if (compact()) {
          <span class="sr-only">{{ label }}</span>
        } @else {
          <span class="text-xs" [class]="labelTone()">{{ label }}</span>
        }
      </span>
    } @else {
      <span class="text-ink-secondary">—</span>
    }
  `,
})
export class WhatsappDeliveryBadge {
  readonly status = input<WhatsappDeliveryStatus | string | null | undefined>();
  /** Icon only — the label becomes the tooltip. */
  readonly compact = input(false);

  private readonly known = computed(() => {
    const value = this.status();
    return value && Object.prototype.hasOwnProperty.call(DELIVERY_STATUS_ICON, value)
      ? (value as WhatsappDeliveryStatus)
      : null;
  });

  protected readonly icon = computed(() => {
    const known = this.known();
    return known ? DELIVERY_STATUS_ICON[known] : 'circle-help';
  });

  protected readonly tone = computed(() => {
    const known = this.known();
    return `shrink-0 ${known ? DELIVERY_STATUS_TONE[known] : 'text-ink-muted'}`;
  });

  protected readonly labelTone = computed(() =>
    this.known() === 'failed' ? 'text-error-500 dark:text-error-400' : 'text-ink-secondary',
  );
}
