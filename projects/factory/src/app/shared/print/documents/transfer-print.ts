import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { TransferRow } from '../../../modules/treasury/data-access/treasury.models';
import { PrintSheet } from '../print-sheet';

/**
 * A treasury transfer — money moved between two of the factory's own places.
 *
 * ## No counterparty, and that is the whole shape of it
 *
 * Both sides belong to the factory, so there is no "bill to" block. What the
 * paper has to make unambiguous instead is **which drawer emptied and which
 * filled** — the one thing a transfer voucher gets queried about, usually by
 * whoever counted a till at closing and came up short.
 *
 * ## The fee is stated even when it is zero
 *
 * Unlike the tax on an invoice, which is omitted when absent. The difference:
 * a bank charge somebody forgot to record and a transfer that genuinely carried
 * none are the same missing line, and the person reconciling the bank statement
 * is the one who has to tell them apart. An explicit zero says the question was
 * asked.
 *
 * ## `amount` is what ARRIVED
 *
 * The source is credited with `amount + feeAmount`, which is why the two are
 * printed as separate lines and totalled: a voucher showing only the amount
 * would not reconcile against the statement it is filed with.
 */
@Component({
  selector: 'app-transfer-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, TranslocoDirective, LocalizedPipe, PrintSheet],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('factory.print.transferVoucher')"
      [docCode]="doc().code"
      [docDate]="doc().transferDate"
    >
      @if (doc().transferStatus === 'reversed') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.reversed') }}
        </p>
      }
      @if (doc().transferStatus === 'draft') {
        <!-- Printing a draft is legitimate — checking one on paper is why. What
             is not legitimate is handing it over as though it were final, and
             the banner is what stops that being invisible. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notPosted') }}
        </p>
      }

      <!-- From and to, side by side and equally weighted: the question this
           voucher answers is which of the two moved, and a layout that made one
           subordinate would invite reading it backwards. -->
      <div class="my-4 flex items-stretch gap-3">
        <div class="flex-1 border border-black p-2">
          <p class="text-[9px] uppercase tracking-wide opacity-60">
            {{ t('factory.print.transferFrom') }}
          </p>
          <p class="text-[12px] font-bold">
            {{ doc().fromTreasuryAccount ? (doc().fromTreasuryAccount!.name | localized) : '—' }}
          </p>
          @if (doc().fromTreasuryAccount?.code) {
            <p dir="ltr" class="font-mono text-[10px] opacity-70">
              {{ doc().fromTreasuryAccount?.code }}
            </p>
          }
        </div>

        <div class="flex items-center text-[16px] font-bold opacity-50">→</div>

        <div class="flex-1 border border-black p-2">
          <p class="text-[9px] uppercase tracking-wide opacity-60">
            {{ t('factory.print.transferTo') }}
          </p>
          <p class="text-[12px] font-bold">
            {{ doc().toTreasuryAccount ? (doc().toTreasuryAccount!.name | localized) : '—' }}
          </p>
          @if (doc().toTreasuryAccount?.code) {
            <p dir="ltr" class="font-mono text-[10px] opacity-70">
              {{ doc().toTreasuryAccount?.code }}
            </p>
          }
        </div>
      </div>

      <div class="flex justify-end">
        <table class="w-[75mm] text-[10px]">
          <tr>
            <td class="py-0.5">{{ t('factory.print.amountArrived') }}</td>
            <td class="py-0.5 text-end tabular-nums">
              {{ doc().amount | number: '1.2-2' }}
            </td>
          </tr>
          <!-- Stated even at zero. See the class note. -->
          <tr>
            <td class="py-0.5">{{ t('factory.print.bankCharge') }}</td>
            <td class="py-0.5 text-end tabular-nums">
              {{ doc().feeAmount | number: '1.2-2' }}
            </td>
          </tr>
          <tr class="border-t-2 border-black font-bold">
            <td class="py-1">{{ t('factory.print.totalWithdrawn') }}</td>
            <td class="py-1 text-end tabular-nums">
              {{ withdrawn() | number: '1.2-2' }}
            </td>
          </tr>
        </table>
      </div>

      <div class="mt-3 text-[10px]">
        @if (doc().instrumentNo) {
          <p>
            {{ t('factory.print.instrumentNo') }}:
            <span dir="ltr" class="font-mono">{{ doc().instrumentNo }}</span>
          </p>
        }
        @if (doc().reference) {
          <p>{{ t('factory.print.reference') }}: {{ doc().reference }}</p>
        }
        @if (doc().notes) {
          <p class="opacity-80">{{ doc().notes }}</p>
        }
      </div>

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureHandedOver') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureReceived') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class TransferPrint {
  readonly doc = input.required<TransferRow>();

  /** What actually left the source: the arrival plus whatever the bank took. */
  protected readonly withdrawn = computed(() => {
    const doc = this.doc();
    return Math.round(((doc.amount ?? 0) + (doc.feeAmount ?? 0)) * 100) / 100;
  });
}
