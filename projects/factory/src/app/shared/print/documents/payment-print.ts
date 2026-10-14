import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { PaymentRow } from '../../../modules/receivables/data-access/receivables.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * A receipt or a payment voucher — one component for both.
 *
 * ## Why one component and not two
 *
 * They are the same document with the money running the other way. `direction`
 * decides three things and nothing else: the title, the word for the party, and
 * which side signs for having handled the cash. Two components would be two
 * places to fix the next time the allocations table changes.
 *
 * ## The allocations ARE the voucher
 *
 * A receipt that says "3,000 received" and not what it was against is a note,
 * not a receipt — the customer cannot check it and the factory cannot prove it.
 * Each allocation prints the code of the document it settled, which the detail
 * endpoint attaches; without that it would print a row of ids.
 *
 * An unallocated payment is legitimate (money on account, nothing chosen yet),
 * and prints with the table omitted rather than with an empty one.
 *
 * ## The signature line is the point of the paper
 *
 * Everything above it is a record the system already holds. The line at the
 * bottom is the only thing printing adds: somebody's name against the fact that
 * cash changed hands.
 */
@Component({
  selector: 'app-payment-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    TranslocoDirective,
    PrintSheet,
    PrintPartyBlock,
  ],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="isReceipt() ? t('factory.print.receiptVoucher') : t('factory.print.paymentVoucher')"
      [docCode]="doc().code"
      [docDate]="doc().paymentDate"
    >
      @if (doc().paymentStatus === 'cancelled') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.cancelled') }}
        </p>
      }
      @if (doc().paymentStatus === 'draft') {
        <!-- Printing a draft is legitimate — checking one on paper is why. What
             is not legitimate is handing it over as though it were final, and
             the banner is what stops that being invisible. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notPosted') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party
          [label]="isReceipt() ? t('factory.print.receivedFrom') : t('factory.print.paidTo')"
          [party]="doc().partner ?? null"
        />

        <div class="shrink-0 text-end text-[10px]">
          <p>
            {{ t('factory.print.method') }}:
            {{ t('factory.paymentMethod.' + doc().method) }}
          </p>
          @if (doc().instrumentNo) {
            <p>
              {{ t('factory.print.instrumentNo') }}:
              <span dir="ltr" class="font-mono">{{ doc().instrumentNo }}</span>
            </p>
          }
          @if (doc().reference) {
            <p>{{ t('factory.print.reference') }}: {{ doc().reference }}</p>
          }
        </div>
      </div>

      <!-- The amount, large, before anything else: it is what the person
           signing is signing for, and it should not need looking for. -->
      <div class="my-4 border-y-2 border-black py-2 text-center">
        <p class="text-[9px] uppercase tracking-wide opacity-60">
          {{ t('factory.print.amount') }}
        </p>
        <p class="text-[20px] font-bold tabular-nums" dir="ltr">
          {{ doc().amount | number: '1.2-2' }}
          <span class="text-[11px] font-normal">{{ currency() }}</span>
        </p>
      </div>

      @if (doc().allocations.length) {
        <p class="mb-1 text-[9px] font-semibold uppercase tracking-wide opacity-60">
          {{ t('factory.print.settles') }}
        </p>
        <table class="w-full border-collapse text-[10px]">
          <thead>
            <tr class="border-y border-black bg-black/5">
              <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.document') }}</th>
              <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.amount') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (allocation of doc().allocations; track $index) {
              <tr class="border-b border-black/15">
                <td class="px-1.5 py-1">
                  @if (allocation.document; as settled) {
                    <span class="opacity-70">
                      {{ t('factory.print.settledKind.' + settled.kind) }}
                    </span>
                    <span dir="ltr" class="ms-1 font-mono font-semibold">
                      {{ settled.code }}
                    </span>
                  } @else {
                    <span class="opacity-60">{{ t('factory.print.onAccount') }}</span>
                  }
                  @if (allocation.notes) {
                    <span class="block opacity-70">{{ allocation.notes }}</span>
                  }
                </td>
                <td class="px-1.5 py-1 text-end tabular-nums">
                  {{ allocation.amount | number: '1.2-2' }}
                </td>
              </tr>
            }
          </tbody>
        </table>

        <!-- Stated rather than assumed equal to the amount: a payment may be
             part-allocated on purpose, and a reader comparing the two is
             exactly who this document is for. -->
        <div class="mt-1 flex justify-end gap-4 text-[10px] font-semibold">
          <span>{{ t('factory.print.allocated') }}</span>
          <span class="tabular-nums">{{ allocated() | number: '1.2-2' }}</span>
        </div>
        @if (unallocated() > 0.009) {
          <div class="flex justify-end gap-4 text-[10px]">
            <span>{{ t('factory.print.onAccount') }}</span>
            <span class="tabular-nums">{{ unallocated() | number: '1.2-2' }}</span>
          </div>
        }
      }

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureCashier') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ isReceipt() ? t('factory.print.signaturePayer') : t('factory.print.signatureReceiver') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class PaymentPrint {
  readonly doc = input.required<PaymentRow>();

  private readonly transloco = inject(TranslocoService);

  /** Money coming IN. Decides the title, the party's word, and who signs. */
  protected readonly isReceipt = computed(
    () => this.doc().direction === 'customer_receipt',
  );

  /** Absent `currencyCode` means the BASE currency — never default to a literal. */
  protected readonly currency = computed(
    () =>
      this.doc().currencyCode ||
      this.transloco.translate('factory.print.baseCurrency'),
  );

  protected readonly allocated = computed(() => {
    const total = (this.doc().allocations ?? []).reduce(
      (sum, a) => sum + (Number(a.amount) || 0),
      0,
    );
    return Math.round(total * 100) / 100;
  });

  protected readonly unallocated = computed(
    () => Math.round(((this.doc().amount ?? 0) - this.allocated()) * 100) / 100,
  );
}
