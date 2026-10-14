import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { ExpenseRow } from '../../../modules/expenses/data-access/expenses.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * An expense voucher — the paper somebody signs for money that left the till.
 *
 * ## The payee may not be a partner at all
 *
 * `partnerId` is optional on an expense and `payeeName` is free text, because
 * the man who fixed the gate is not a supplier record and never will be. So the
 * party block is fed a synthesised party when there is no partner, rather than
 * printing a blank where a name belongs.
 *
 * ## `settlement` is the fact that changes what this paper IS
 *
 * A `paid` voucher settled itself at the till — the signature line is a receipt
 * for cash handed over. An `on_credit` one is a liability recorded; nobody has
 * been paid yet, and a signature saying they have would be a lie on a document.
 * So the footer says which, and the second signature line changes with it.
 *
 * ## The category, not the account
 *
 * A line names a category — "electricity", "fuel" — which is what a person
 * reads. The account it maps to is an accountant's business and is deliberately
 * not on the paper the storekeeper signs.
 */
@Component({
  selector: 'app-expense-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    TranslocoDirective,
    LocalizedPipe,
    PrintSheet,
    PrintPartyBlock,
  ],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('factory.print.expenseVoucher')"
      [docCode]="doc().code"
      [docDate]="doc().expenseDate"
    >
      @if (doc().expenseStatus === 'cancelled') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.cancelled') }}
        </p>
      }
      @if (doc().expenseStatus === 'draft') {
        <!-- Printing a draft is legitimate — checking one on paper is why. What
             is not legitimate is handing it over as though it were final, and
             the banner is what stops that being invisible. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notPosted') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party [label]="t('factory.print.paidTo')" [party]="payee()" />

        <div class="shrink-0 text-end text-[10px]">
          <p class="font-semibold">
            {{ t('factory.settlement.' + doc().settlement) }}
          </p>
          @if (doc().documentNo) {
            <p>
              {{ t('factory.print.documentNo') }}:
              <span dir="ltr" class="font-mono">{{ doc().documentNo }}</span>
            </p>
          }
          @if (doc().reference) {
            <p>{{ t('factory.print.reference') }}: {{ doc().reference }}</p>
          }
        </div>
      </div>

      <table class="w-full border-collapse text-[10px]">
        <thead>
          <tr class="border-y border-black bg-black/5">
            <th class="px-1.5 py-1 text-start font-semibold">#</th>
            <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.category') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.amount') }}</th>
          </tr>
        </thead>
        <tbody>
          @for (line of doc().lines; track $index) {
            <tr class="border-b border-black/15">
              <td class="px-1.5 py-1 align-top">{{ $index + 1 }}</td>
              <td class="px-1.5 py-1 align-top">
                <span class="font-medium">
                  {{ line.category ? (line.category.name | localized) : '—' }}
                </span>
                @if (line.description) {
                  <span class="block opacity-70">{{ line.description }}</span>
                }
              </td>
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.amount | number: '1.2-2' }}
              </td>
            </tr>
          }
        </tbody>
      </table>

      <div class="mt-3 flex justify-end">
        <table class="w-[70mm] text-[10px]">
          <tr>
            <td class="py-0.5">{{ t('factory.print.subtotal') }}</td>
            <td class="py-0.5 text-end tabular-nums">
              {{ doc().subtotalAmount | number: '1.2-2' }}
            </td>
          </tr>
          @if (doc().taxAmount) {
            <tr>
              <!-- The RECOVERABLE half only — an asset, not a cost. A tax that
                   cannot be reclaimed is part of what the thing cost and sits
                   in a line above. -->
              <td class="py-0.5">{{ t('factory.print.recoverableTax') }}</td>
              <td class="py-0.5 text-end tabular-nums">
                {{ doc().taxAmount | number: '1.2-2' }}
              </td>
            </tr>
          }
          <tr class="border-t-2 border-black font-bold">
            <td class="py-1">{{ t('factory.print.total') }}</td>
            <td class="py-1 text-end tabular-nums">
              {{ doc().totalAmount | number: '1.2-2' }}
              <span class="text-[9px] font-normal">{{ currency() }}</span>
            </td>
          </tr>
        </table>
      </div>

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureAccountant') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          <!-- A PAID voucher is a receipt for cash handed over; one recorded on
               credit is a liability nobody has settled, and a signature saying
               otherwise would be a lie on a document. -->
          {{
            doc().settlement === 'paid'
              ? t('factory.print.signatureReceivedCash')
              : t('factory.print.signatureApproval')
          }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class ExpensePrint {
  readonly doc = input.required<ExpenseRow>();

  private readonly transloco = inject(TranslocoService);

  /**
   * The payee, whether or not there is a partner record for them.
   *
   * `payeeName` is free text precisely because the man who fixed the gate is
   * not a supplier and never will be. Falling back to it is what stops the
   * block printing a blank where a name belongs.
   */
  protected readonly payee = computed(() => {
    const doc = this.doc();
    if (doc.partner) return doc.partner;
    return doc.payeeName ? { name: doc.payeeName } : null;
  });

  protected readonly currency = computed(
    () =>
      this.doc().currencyCode ||
      this.transloco.translate('factory.print.baseCurrency'),
  );
}
