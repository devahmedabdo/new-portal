import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space-ui/ui';
import {
  ALERT_STATUS_COLOR,
  AlertStatus,
  CLAIM_STATUS_COLOR,
  InsuranceClaimStatus,
  INVOICE_STATUS_COLOR,
  InvoiceStatus,
  RESULT_FLAG_COLOR,
  RESULT_FLAG_ICON,
  RESULT_STATUS_COLOR,
  ResultFlag,
  ResultStatus,
  VISIT_ITEM_STATUS_COLOR,
  VISIT_PRIORITY_COLOR,
  VISIT_STATUS_COLOR,
  VisitItemStatus,
  VisitPriority,
  VisitStatus,
} from '../../core/models/lis.enums';

/**
 * One badge for every LIS status, so the same state never reads differently on
 * two screens. `kind` picks the color map; the label comes from
 * `lis.<kind>.<value>` in the translation bundle.
 *
 *   <app-status-badge kind="visit" [value]="row.status" />
 *   <app-status-badge kind="flag" [value]="item.flag" />
 */
export type StatusKind =
  | 'visit'
  | 'visitItem'
  | 'priority'
  | 'result'
  | 'flag'
  | 'alert'
  | 'invoice'
  | 'claim'
  | 'entity'
  | 'activation';

type AnyStatus =
  | VisitStatus
  | VisitItemStatus
  | VisitPriority
  | ResultStatus
  | ResultFlag
  | AlertStatus
  | InvoiceStatus
  | InsuranceClaimStatus
  | string;

const COLOR_MAPS: Record<StatusKind, Record<string, Color>> = {
  visit: VISIT_STATUS_COLOR,
  visitItem: VISIT_ITEM_STATUS_COLOR,
  priority: VISIT_PRIORITY_COLOR,
  result: RESULT_STATUS_COLOR,
  flag: RESULT_FLAG_COLOR,
  alert: ALERT_STATUS_COLOR,
  invoice: INVOICE_STATUS_COLOR,
  claim: CLAIM_STATUS_COLOR,
  entity: { active: 'success', inactive: 'neutral', deleted: 'error' },
  // `isActive` on a branch — retired from the pickers, but its records stay
  // reachable. Deliberately separate from `entity`, which is the soft-delete
  // lifecycle: a retired branch is still an `active` record.
  activation: { live: 'success', suspended: 'warning' },
};

@Component({
  selector: 'app-status-badge',
  imports: [Badge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (value(); as status) {
      <sa-badge [color]="color()" [icon]="icon()" [full_rounded]="true">
        {{ 'lis.' + kind() + '.' + status | transloco }}
      </sa-badge>
    } @else {
      <span class="text-ink-secondary">—</span>
    }
  `,
})
export class StatusBadge {
  readonly kind = input.required<StatusKind>();
  readonly value = input<AnyStatus | null | undefined>();

  protected readonly color = computed<Color>(
    () => COLOR_MAPS[this.kind()][String(this.value())] ?? 'neutral',
  );

  /** Out-of-range flags carry a direction arrow; every other badge is plain. */
  protected readonly icon = computed(() =>
    this.kind() === 'flag' ? (RESULT_FLAG_ICON[this.value() as ResultFlag] ?? '') : '',
  );
}
