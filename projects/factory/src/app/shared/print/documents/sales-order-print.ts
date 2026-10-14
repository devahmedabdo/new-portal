import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { SalesOrderRow } from '../../../modules/sales/data-access/sales.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * A sales order, as the customer's copy of what was agreed.
 *
 * ## It is a CONFIRMATION, and that decides what is on it
 *
 * The purchase order is an instruction going out; this is the answer coming
 * back — "we have you down for 40 tonnes of 125 gsm at 19.80, wanted by the
 * 12th". So the required date is prominent beside the party, and the terms the
 * two sides agreed (delivery, payment) print under the figures: a copy that
 * omits them settles no argument later.
 *
 * ## Width is a column, not a note
 *
 * A reel order is a width order — 1,250 mm and 1,600 mm off the same grade are
 * different products to a corrugator, and a line that leaves the width to the
 * description is the line that gets slit wrong. The column appears only when
 * some line carries one, so a bale order does not print an empty column.
 *
 * ## A draft prints with a banner
 *
 * The purchase order's rule in reverse, for the same reason: a draft handed to a
 * customer is a commitment the factory has not made, and they will plan against
 * it anyway.
 *
 * ## Nothing here says how much has been delivered
 *
 * That belongs on the delivery notes, where it is auditable. An order
 * confirmation that also reports progress is a document that is wrong by the
 * next morning, in the customer's file, with no way to correct it.
 */
@Component({
  selector: 'app-sales-order-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    TranslocoDirective,
    LocalizedPipe,
    PrintSheet,
    PrintPartyBlock,
  ],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('factory.print.salesOrder')"
      [docCode]="doc().code"
      [docDate]="doc().orderDate"
    >
      @if (doc().orderStatus === 'cancelled') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.cancelled') }}
        </p>
      } @else if (doc().orderStatus === 'draft') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notApproved') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party [label]="t('factory.print.billTo')" [party]="doc().partner ?? null" />

        <div class="shrink-0 text-end text-[10px]">
          @if (doc().requiredDate) {
            <p class="text-[11px] font-semibold">
              {{ t('factory.print.requiredDate') }}:
              <span dir="ltr">{{ doc().requiredDate | date: 'yyyy-MM-dd' }}</span>
            </p>
          }
          @if (doc().warehouse) {
            <p>{{ t('factory.print.deliverTo') }}: {{ doc().warehouse!.name | localized }}</p>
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
            <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.item') }}</th>
            @if (hasWidths()) {
              <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.width') }}</th>
            }
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.quantity') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">
              {{ t('factory.print.unitPrice') }}
              <span class="text-[9px] font-normal">{{ currency() }}</span>
            </th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.lineTotal') }}</th>
          </tr>
        </thead>
        <tbody>
          @for (line of doc().lines; track $index) {
            <tr class="border-b border-black/15">
              <td class="px-1.5 py-1 align-top">{{ $index + 1 }}</td>
              <td class="px-1.5 py-1 align-top">
                <span class="font-medium">{{ line.item ? (line.item.name | localized) : '—' }}</span>
                @if (line.item?.code) {
                  <span dir="ltr" class="ms-1 font-mono opacity-60">{{ line.item?.code }}</span>
                }
                @if (line.notes) {
                  <span class="block opacity-70">{{ line.notes }}</span>
                }
              </td>
              @if (hasWidths()) {
                <td class="px-1.5 py-1 text-end align-top tabular-nums">
                  @if (line.width) {
                    {{ line.width | number: '1.0-0' }}
                    <span class="opacity-60">mm</span>
                  } @else {
                    —
                  }
                </td>
              }
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.quantity | number: '1.0-3' }}
                @if (line.item?.baseUomId; as uom) {
                  <span class="opacity-60">{{ uom.name | localized }}</span>
                }
              </td>
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.foreignUnitPrice ?? line.unitPrice | number: '1.2-2' }}
              </td>
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.foreignLineTotal ?? line.lineTotal | number: '1.2-2' }}
              </td>
            </tr>
          }
        </tbody>
      </table>

      <div class="mt-3 flex justify-end">
        <table class="w-[70mm] text-[10px]">
          <tr class="border-t-2 border-black font-bold">
            <td class="py-1">{{ t('factory.print.total') }}</td>
            <td class="py-1 text-end tabular-nums">
              {{ doc().foreignTotalAmount ?? doc().totalAmount | number: '1.2-2' }}
              <span class="text-[9px] font-normal">{{ currency() }}</span>
            </td>
          </tr>
        </table>
      </div>

      <!-- What the two sides agreed beyond the price. A copy without these
           settles no argument about a late lorry or a late payment. -->
      @if (doc().deliveryTerms || doc().paymentTerms) {
        <div class="mt-3 text-[10px]">
          @if (doc().deliveryTerms) {
            <p>{{ t('factory.print.deliveryTerms') }}: {{ doc().deliveryTerms }}</p>
          }
          @if (doc().paymentTerms) {
            <p>{{ t('factory.print.paymentTerms') }}: {{ doc().paymentTerms }}</p>
          }
        </div>
      }

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureSales') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureCustomer') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class SalesOrderPrint {
  private readonly transloco = inject(TranslocoService);

  readonly doc = input.required<SalesOrderRow>();

  /** Only a reel order has widths; a bale order should not print an empty column. */
  protected readonly hasWidths = computed(() =>
    (this.doc().lines ?? []).some((line) => Boolean(line.width)),
  );

  /**
   * The currency the figures are in.
   *
   * `currencyCode` absent means the BASE currency — the ordinary case — and it
   * is named rather than left blank, because a price with no currency on a
   * document going to a customer is the one ambiguity nobody can afford.
   */
  protected readonly currency = computed(
    () => this.doc().currencyCode || this.transloco.translate('factory.print.baseCurrency'),
  );
}
