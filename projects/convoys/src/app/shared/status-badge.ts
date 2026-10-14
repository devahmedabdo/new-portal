import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Color } from '@space/ui';

import { PaymentState } from '../core/data/models';

type BadgeKind = 'payment' | 'delivery' | 'convoy' | 'test';

/**
 * The four states this app colours, in one component.
 *
 * They were previously inline ternaries on class strings, repeated per screen
 * (`patient.done ? 'bg-green-200 text-green-800' : 'bg-red-200 text-red-800'`),
 * which is how the same state ended up green on one screen and blue on the
 * next. Colour and copy for a state are decided once, here.
 */
@Component({
  selector: 'app-status-badge',
  imports: [Badge, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-badge *transloco="let t" [color]="color()" [icon]="icon()">{{ t(labelKey()) }}</sa-badge>
  `,
})
export class StatusBadge {
  readonly kind = input.required<BadgeKind>();
  /**
   * `PaymentState` for payment, a boolean for the rest: delivered, closed, or
   * enabled respectively.
   */
  readonly value = input.required<PaymentState | boolean>();

  protected readonly color = computed<Color>(() => {
    const value = this.value();
    switch (this.kind()) {
      case 'payment':
        return value === 'paid' ? 'success' : value === 'partial' ? 'warning' : 'error';
      case 'delivery':
        return value ? 'success' : 'neutral';
      case 'convoy':
        // Closed is the "value" here, and a closed convoy is not a failure —
        // it is a finished one.
        return value ? 'neutral' : 'success';
      case 'test':
        return value ? 'success' : 'neutral';
    }
  });

  protected readonly icon = computed(() => {
    const value = this.value();
    switch (this.kind()) {
      case 'payment':
        return value === 'paid' ? 'circle-check' : value === 'partial' ? 'clock' : 'circle-error';
      case 'delivery':
        return value ? 'badge-check' : 'hour-glass';
      case 'convoy':
        return value ? 'lock' : 'shipping-truck';
      case 'test':
        return value ? '' : 'lock';
    }
  });

  protected readonly labelKey = computed(() => {
    const value = this.value();
    switch (this.kind()) {
      case 'payment':
        return `cv.visits.payment.${value}`;
      case 'delivery':
        return value ? 'cv.visits.delivery.delivered' : 'cv.visits.delivery.pending';
      case 'convoy':
        return value ? 'cv.convoy.closed' : 'cv.convoy.open';
      case 'test':
        return value ? 'common.active' : 'common.inactive';
    }
  });
}
