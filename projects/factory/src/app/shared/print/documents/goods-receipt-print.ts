import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { GoodsReceiptRow } from '../../../modules/purchasing/data-access/purchasing.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * A goods receipt — the gate note, and the one document here that a driver
 * stands and waits for.
 *
 * ## The weighbridge is the top of the page, not a detail
 *
 * Gross, tare and net are what the load was accepted on, and net is a DERIVED
 * figure the driver cannot see being calculated. Printing all three is what
 * lets him check the arithmetic on the spot, which is the only moment anybody
 * ever will. A receipt showing only the net is a number to argue with later.
 *
 * The block is omitted entirely when nothing was weighed — a receipt for
 * boxed goods is a real receipt, and three empty weights would read as a
 * broken scale.
 *
 * ## Prices are NOT on it
 *
 * Deliberate. This is signed at the gate by a driver and a storekeeper, neither
 * of whom is party to what the factory pays. The quantities are the agreement;
 * the money is on the invoice that follows.
 */
@Component({
  selector: 'app-goods-receipt-print',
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
      [title]="t('factory.print.goodsReceipt')"
      [docCode]="doc().code"
      [docDate]="doc().receiptDate"
    >
      @if (doc().receiptStatus === 'reversed') {
        <p class="mb-3 border border-black rounded-xl border-neutral-400 px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.reversed') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party
          [label]="t('factory.print.supplier')"
          [party]="doc().partner ?? null"
        />

        <div class="shrink-0 text-end text-[10px]">
          @if (doc().purchaseOrder) {
            <p>
              {{ t('factory.print.againstOrder') }}:
              <span dir="ltr" class="font-mono font-semibold">
                {{ doc().purchaseOrder?.code }}
              </span>
            </p>
          }
          @if (doc().vehicleNo) {
            <p>
              {{ t('factory.print.vehicleNo') }}:
              <span dir="ltr" class="font-mono">{{ doc().vehicleNo }}</span>
            </p>
          }
          @if (doc().driverName) {
            <p>{{ t('factory.print.driver') }}: {{ doc().driverName }}</p>
          }
        </div>
      </div>

      <!-- All three weights, so the driver can check the subtraction while he
           is standing there. Omitted whole when nothing was weighed. -->
      @if (doc().grossWeight || doc().tareWeight || doc().netWeight) {
        <div class="my-3 flex gap-2 text-center text-[10px]">
          <div class="flex-1 border border-black py-1">
            <p class="text-[9px] uppercase opacity-60">{{ t('factory.print.gross') }}</p>
            <p class="font-semibold tabular-nums">{{ doc().grossWeight | number: '1.0-3' }}</p>
          </div>
          <div class="flex-1 border border-black py-1">
            <p class="text-[9px] uppercase opacity-60">{{ t('factory.print.tare') }}</p>
            <p class="font-semibold tabular-nums">{{ doc().tareWeight | number: '1.0-3' }}</p>
          </div>
          <div class="flex-1 border-2 border-black py-1">
            <p class="text-[9px] uppercase opacity-60">{{ t('factory.print.net') }}</p>
            <p class="font-bold tabular-nums">{{ doc().netWeight | number: '1.0-3' }}</p>
          </div>
        </div>

        @if (doc().weighInAt || doc().weighOutAt) {
          <p class="mb-2 text-[9px] opacity-60" dir="ltr">
            {{ doc().weighInAt | date: 'yyyy-MM-dd HH:mm' }}
            —
            {{ doc().weighOutAt | date: 'yyyy-MM-dd HH:mm' }}
          </p>
        }
      }

      <table class="w-full border-collapse text-[10px]">
        <thead>
          <tr class="border-y border-black bg-black/5">
            <th class="px-1.5 py-1 text-start font-semibold">#</th>
            <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.item') }}</th>
            <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.supplierLotNo') }}</th>
            <!--
              Three quantities, not one, because they are three different
              claims. The driver delivered the RECEIVED figure; the storekeeper
              refused the REJECTED one; the ACCEPTED figure is what entered
              stock and what the supplier's invoice will be checked against.
              Printing only the last would leave the driver signing for a
              rejection he cannot see.
            -->
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.received') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.rejected') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.accepted') }}</th>
          </tr>
        </thead>
        <tbody>
          @for (line of doc().lines; track $index) {
            <tr class="border-b border-black/15">
              <td class="px-1.5 py-1 align-top">{{ $index + 1 }}</td>
              <td class="px-1.5 py-1 align-top">
                <span class="font-medium">
                  {{ line.item ? (line.item.name | localized) : '—' }}
                </span>
                @if (line.item?.code) {
                  <span dir="ltr" class="ms-1 font-mono opacity-60">{{ line.item?.code }}</span>
                }
                @if (line.notes) {
                  <span class="block opacity-70">{{ line.notes }}</span>
                }
              </td>
              <td dir="ltr" class="px-1.5 py-1 align-top font-mono">
                {{ line.supplierLotNo || '—' }}
              </td>
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.receivedQuantity | number: '1.0-3' }}
              </td>
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.rejectedQuantity | number: '1.0-3' }}
                @if (line.rejectionReason) {
                  <span class="block text-[9px] opacity-70">{{ line.rejectionReason }}</span>
                }
              </td>
              <td class="px-1.5 py-1 text-end align-top font-semibold tabular-nums">
                {{ line.acceptedQuantity | number: '1.0-3' }}
                @if (line.item?.baseUomId; as uom) {
                  <span class="font-normal opacity-60">{{ uom.name | localized }}</span>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureDriver') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureStorekeeper') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class GoodsReceiptPrint {
  readonly doc = input.required<GoodsReceiptRow>();
}
