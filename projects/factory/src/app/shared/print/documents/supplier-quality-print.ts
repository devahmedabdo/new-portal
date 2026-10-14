import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { MoneyPipe } from '../../money.pipe';
import { PrintSheet } from '../print-sheet';

/** One supplier's row, as the report screen holds it. */
export interface SupplierQualityPrintRow {
  partnerId: string;
  /** Resolved on the screen — the aggregation returns ids, not names. */
  name: string;
  receiptCount: number;
  received: number;
  deducted: number;
  rejected: number;
  accepted: number;
  rejectionRate: number;
  value: number;
}

/**
 * Supplier quality, on paper.
 *
 * ## A REPORT, not a document — and that is the only thing unusual here
 *
 * The other eight print components take one record fetched by id. This one is
 * handed the rows the screen is already showing, because a report has no id to
 * fetch and re-fetching would print something other than what was on screen: a
 * different sort order, or a period somebody had since changed.
 *
 * Everything else follows the same rules as the documents beside it —
 * `<app-print-sheet>` for the letterhead, literal black rather than a design
 * token, and 186 mm of printable width.
 *
 * ## The period is in the SUBTITLE, not left to be inferred
 *
 * A page of supplier figures with no date range on it is one nobody can place
 * six months later, and this report is precisely the thing carried into a
 * supplier review.
 *
 * ## The rejection rate is NOT summed
 *
 * Every other column totals; adding percentages gives a number that means
 * nothing. The footer's rate is the period's own — rejected over received —
 * which is what the screen shows and what the server computes per supplier.
 */
@Component({
  selector: 'app-supplier-quality-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, TranslocoDirective, PrintSheet, MoneyPipe],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('factory.supplierQuality.title')"
      [subtitle]="period()"
    >
      <table class="w-full border-collapse text-[10px]">
        <thead>
          <tr class="border-y border-black bg-black/5">
            <th class="px-1.5 py-1 text-start font-semibold">
              {{ t('factory.partners.supplier') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.receipts') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.received') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.deducted') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.rejected') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.rejectionRate') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.accepted') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.supplierQuality.value') }}
            </th>
          </tr>
        </thead>

        <tbody>
          @for (row of rows(); track row.partnerId) {
            <tr class="border-b border-black/20">
              <td class="px-1.5 py-1">{{ row.name }}</td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.receiptCount | number }}
              </td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.received | number: '1.0-3' }}
              </td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.deducted | number: '1.0-3' }}
              </td>
              <!--
                Bold rather than red: a colour is the first thing a mono laser
                printer throws away, and this is the column the page exists for.
              -->
              <td
                class="px-1.5 py-1 text-end tabular-nums"
                dir="ltr"
                [class.font-bold]="row.rejected > 0"
              >
                {{ row.rejected | number: '1.0-3' }}
              </td>
              <td
                class="px-1.5 py-1 text-end tabular-nums"
                dir="ltr"
                [class.font-bold]="row.rejectionRate >= 3"
              >
                {{ row.rejectionRate | number: '1.2-2' }}%
              </td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.accepted | number: '1.0-3' }}
              </td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.value | money }}
              </td>
            </tr>
          }
        </tbody>

        <tfoot>
          <tr class="border-t-2 border-black font-bold">
            <td class="px-1.5 py-1">{{ t('common.total') }}</td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().receiptCount | number }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().received | number: '1.0-3' }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().deducted | number: '1.0-3' }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().rejected | number: '1.0-3' }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().rejectionRate | number: '1.2-2' }}%
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().accepted | number: '1.0-3' }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().value | money }}
            </td>
          </tr>
        </tfoot>
      </table>

      <!--
        Said on the paper, because somebody reading a printout cannot hover a
        tooltip. Deducted and rejected are different things, and a page that
        does not say so invites them being added together.
      -->
      <p class="mt-3 text-[9px] leading-snug opacity-70">
        {{ t('factory.supplierQuality.hint') }}
      </p>
    </app-print-sheet>
  `,
})
export class SupplierQualityPrint {
  /** In the order the screen had them, so the paper matches what was ranked. */
  readonly rows = input.required<SupplierQualityPrintRow[]>();
  /** "2026-09-01 → 2026-09-30", or empty when no range was set. */
  readonly period = input<string>('');

  /**
   * Summed from the rows on the page, not passed in.
   *
   * One definition of the total, in the component that prints it — a figure
   * handed in separately is one that can disagree with the rows underneath it.
   */
  protected readonly totals = computed(() => {
    const rows = this.rows();
    const received = rows.reduce((sum, row) => sum + row.received, 0);
    const rejected = rows.reduce((sum, row) => sum + row.rejected, 0);

    return {
      receiptCount: rows.reduce((sum, row) => sum + row.receiptCount, 0),
      received,
      deducted: rows.reduce((sum, row) => sum + row.deducted, 0),
      rejected,
      accepted: rows.reduce((sum, row) => sum + row.accepted, 0),
      value: rows.reduce((sum, row) => sum + row.value, 0),
      // Guarded: a period with no receipts reads 0, never NaN.
      rejectionRate: received > 0 ? (rejected / received) * 100 : 0,
    };
  });
}
