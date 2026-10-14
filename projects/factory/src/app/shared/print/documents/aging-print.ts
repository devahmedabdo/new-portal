import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { PrintSheet } from '../print-sheet';

/** One outstanding document, flattened by the screen that is printing it. */
export interface AgingPrintRow {
  id: string;
  /** The number the other party recognises — their invoice no, else our code. */
  reference: string;
  partner: string;
  invoiceDate: string;
  dueDate: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  /** `current` | `1-30` | … — resolved to a label by this component. */
  bucket: string;
  /** Days past due, or `null` when no terms were agreed. */
  daysLate: number | null;
}

/**
 * Aging, on paper — who owes the factory, or whom the factory owes.
 *
 * ## The buckets are printed as a SUMMARY, not just as a column
 *
 * This page is carried into a collections meeting, and the first question there
 * is how much is over ninety days, not which invoice. The band across the top
 * answers it without anybody adding a column of figures by hand.
 *
 * The figures come in already bucketed: the boundaries live in
 * `receivables.models` and are applied once, on the screen. Re-deriving them
 * here would put the definition of "31-60 days" in two places, and a printout
 * that disagrees with the screen it was printed from is worse than no printout.
 *
 * ## A row with no due date says so
 *
 * It prints a dash rather than zero days late. A factory does not always agree
 * terms, and "0 days overdue" is a claim about an agreement that never existed.
 *
 * ## Bold, never colour
 *
 * The oldest bands are the point of the page, and colour is the first thing a
 * mono laser printer throws away.
 */
@Component({
  selector: 'app-aging-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, TranslocoDirective, PrintSheet],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="title()"
      [subtitle]="asOf()"
    >
      <!-- The answer to the question this page is opened to ask. -->
      <table class="mb-3 w-full border-collapse text-[10px]">
        <thead>
          <tr class="border-y border-black bg-black/5">
            @for (bucket of bucketOrder(); track bucket) {
              <th class="px-1.5 py-1 text-end font-semibold">
                {{ t('factory.aging.bucket.' + bucket) }}
              </th>
            }
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.aging.total') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr class="border-b border-black/20">
            @for (bucket of bucketOrder(); track bucket) {
              <td
                class="px-1.5 py-1 text-end tabular-nums"
                dir="ltr"
                [class.font-bold]="bucket === '61-90' || bucket === '90+'"
              >
                {{ bucketTotals()[bucket] | number: '1.2-2' }}
              </td>
            }
            <td class="px-1.5 py-1 text-end font-bold tabular-nums" dir="ltr">
              {{ totals().remaining | number: '1.2-2' }}
            </td>
          </tr>
        </tbody>
      </table>

      <table class="w-full border-collapse text-[10px]">
        <thead>
          <tr class="border-y border-black bg-black/5">
            <th class="px-1.5 py-1 text-start font-semibold">
              {{ t('factory.aging.fields.reference') }}
            </th>
            <th class="px-1.5 py-1 text-start font-semibold">
              {{ t('factory.aging.fields.partner') }}
            </th>
            <th class="px-1.5 py-1 text-start font-semibold">
              {{ t('factory.aging.fields.invoiceDate') }}
            </th>
            <th class="px-1.5 py-1 text-start font-semibold">
              {{ t('factory.aging.fields.dueDate') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.aging.fields.total') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.aging.fields.paid') }}
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.aging.fields.remaining') }}
            </th>
            <th class="px-1.5 py-1 text-start font-semibold">
              {{ t('factory.aging.fields.age') }}
            </th>
          </tr>
        </thead>

        <tbody>
          @for (row of rows(); track row.id) {
            <tr class="border-b border-black/20">
              <td class="px-1.5 py-1 font-medium">{{ row.reference }}</td>
              <td class="px-1.5 py-1">{{ row.partner }}</td>
              <td class="px-1.5 py-1 tabular-nums" dir="ltr">
                {{ row.invoiceDate }}
              </td>
              <td class="px-1.5 py-1 tabular-nums" dir="ltr">
                {{ row.dueDate || '—' }}
              </td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.totalAmount | number: '1.2-2' }}
              </td>
              <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
                {{ row.paidAmount | number: '1.2-2' }}
              </td>
              <td class="px-1.5 py-1 text-end font-medium tabular-nums" dir="ltr">
                {{ row.remainingAmount | number: '1.2-2' }}
              </td>
              <td
                class="px-1.5 py-1"
                [class.font-bold]="row.bucket === '61-90' || row.bucket === '90+'"
              >
                {{ t('factory.aging.bucket.' + row.bucket) }}
                @if (row.daysLate !== null && row.daysLate > 0) {
                  <span class="opacity-70">
                    · {{ t('factory.aging.daysLate', { days: row.daysLate }) }}
                  </span>
                }
              </td>
            </tr>
          }
        </tbody>

        <tfoot>
          <tr class="border-t-2 border-black font-bold">
            <td class="px-1.5 py-1" colspan="4">{{ t('common.total') }}</td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().total | number: '1.2-2' }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().paid | number: '1.2-2' }}
            </td>
            <td class="px-1.5 py-1 text-end tabular-nums" dir="ltr">
              {{ totals().remaining | number: '1.2-2' }}
            </td>
            <td class="px-1.5 py-1"></td>
          </tr>
        </tfoot>
      </table>
    </app-print-sheet>
  `,
})
export class AgingPrint {
  /** In the order the screen had them — worst first. */
  readonly rows = input.required<AgingPrintRow[]>();
  /** Already localized by the screen: receivables or payables. */
  readonly title = input<string>('');
  /** The date the picture was taken, so a filed copy can be placed later. */
  readonly asOf = input<string>('');
  /** The bucket order, passed in so it matches `AGE_BUCKETS` exactly once. */
  readonly bucketOrder = input.required<readonly string[]>();

  /**
   * Summed from the rows on the page, not passed in.
   *
   * One definition of the total, in the component that prints it — a figure
   * handed in separately is one that can disagree with the rows beneath it.
   */
  protected readonly totals = computed(() => {
    const rows = this.rows();
    const sum = (pick: (row: AgingPrintRow) => number) =>
      Math.round(rows.reduce((acc, row) => acc + (pick(row) || 0), 0) * 100) /
      100;

    return {
      total: sum((row) => row.totalAmount),
      paid: sum((row) => row.paidAmount),
      remaining: sum((row) => row.remainingAmount),
    };
  });

  /** What is outstanding per band, from the bucket each row already carries. */
  protected readonly bucketTotals = computed(() => {
    const totals: Record<string, number> = {};
    for (const bucket of this.bucketOrder()) totals[bucket] = 0;
    for (const row of this.rows()) {
      totals[row.bucket] =
        (totals[row.bucket] ?? 0) + (Number(row.remainingAmount) || 0);
    }
    for (const key of Object.keys(totals)) {
      totals[key] = Math.round(totals[key] * 100) / 100;
    }
    return totals;
  });
}
