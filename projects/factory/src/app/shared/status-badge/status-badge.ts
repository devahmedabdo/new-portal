import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Badge, Color } from '@space/ui';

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
 * being folded into these. Accounting brought the first two:
 *
 *  - `entryStatus`  where a journal entry stands. `reversed` is WARNING, not
 *                   error: a reversed entry is not a failure, it is a
 *                   correction that happened, and it is still in the books.
 *  - `yearStatus`   whether a fiscal year still accepts entries. A closed year
 *                   is neutral rather than error — closing one is the normal
 *                   end of a year, not something that went wrong.
 */
export type StatusKind =
  | 'entity'
  | 'usable'
  | 'entryStatus'
  | 'yearStatus'
  | 'rateSourceType'
  | 'invoiceStatus'
  | 'paymentStatus'
  | 'paymentDirection'
  | 'expenseStatus'
  | 'settlement'
  | 'treasuryType'
  | 'transferStatus';

const COLOR_MAPS: Record<StatusKind, Record<string, Color>> = {
  entity: { active: 'primary', inactive: 'error', deleted: 'error' },
  usable: { true: 'success', false: 'neutral' },
  entryStatus: { draft: 'neutral', posted: 'success', reversed: 'warning' },
  yearStatus: { open: 'success', closed: 'neutral' },
  /*
   * A day carries several true rates and the colour says which authority
   * answered, not whether anything is wrong.
   *
   * `official` is `primary` rather than `success`: it is the rate an auditor
   * expects and the one a transaction defaults to, but "the central bank
   * published" is not a good outcome, it is the baseline. The bank rates are
   * `warning` because they are the ones that differ from the official figure —
   * which is the thing worth noticing on a row, not an error.
   */
  /*
   * A cancelled invoice is `warning`, not `error`: cancelling one is ordinary
   * practice with a reversing entry behind it, not something that went wrong.
   * The same call `yearStatus` makes for a closed year.
   */
  invoiceStatus: { draft: 'neutral', posted: 'success', cancelled: 'warning' },
  paymentStatus: { draft: 'neutral', posted: 'success', cancelled: 'warning' },
  /*
   * Direction is not a health signal — money out is not worse than money in —
   * so the two colours only have to be TELLABLE APART at a glance in a mixed
   * list, which is the whole reason one collection holds both.
   */
  paymentDirection: { supplier_payment: 'warning', customer_receipt: 'primary' },
  /*
   * A cancelled voucher is warning rather than error, the call every
   * *Status map here makes: cancelling one is ordinary practice with a
   * reversing entry behind it, not something that went wrong.
   */
  expenseStatus: { draft: 'neutral', posted: 'success', cancelled: 'warning' },
  /*
   * Which KIND of place the money is, not a health signal — a till is not worse
   * than a bank account. The two colours only have to be tellable apart at a
   * glance in a mixed list, which is the whole reason one collection holds both.
   */
  treasuryType: { cashbox: 'warning', bank: 'primary' },
  /*
   * The same three-state map the journal uses, and for the same reason: a
   * REVERSED transfer is `warning` rather than `error` because reversing one is
   * ordinary practice with an opposite transfer behind it. The row still counts.
   */
  transferStatus: { draft: 'neutral', posted: 'success', reversed: 'warning' },
  /*
   * Settlement is not a health signal — paying at the till is not better
   * than agreeing terms — so the two colours only have to be TELLABLE APART
   * in a mixed list. `on_credit` is `warning` because it is the one that
   * leaves something owed, which is the fact worth spotting on a row.
   */
  settlement: { paid: 'success', on_credit: 'warning' },
  rateSourceType: {
    official: 'primary',
    market: 'neutral',
    bank_buy: 'warning',
    bank_sell: 'warning',
    manual: 'neutral',
  },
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
