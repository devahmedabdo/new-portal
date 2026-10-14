import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { DeliveryNoteRow } from '../../../modules/sales/data-access/sales.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * A delivery note — the paper that travels with the load.
 *
 * ## It leaves the building with the goods, which decides everything about it
 *
 * The customer's driver signs it at their gate, and their copy is what they
 * check the goods against. So it carries the quantities, the vehicle and the
 * delivery address, and the signature line at the bottom is the point of
 * printing it at all.
 *
 * ## Prices are NOT on it
 *
 * The same rule as the goods receipt, for a stronger reason: this one goes to
 * the CUSTOMER's warehouse, where a gate clerk and a driver read it. What the
 * factory charges is on the invoice, which goes to their accounts department.
 * Printing prices on the despatch note puts the pricing in front of everyone
 * who unloads the lorry.
 *
 * ## A draft despatch prints with a banner
 *
 * The stock has not left the ledger until it is posted. A note handed to a
 * driver from a draft is a load that left with no movement behind it, and
 * nothing downstream would ever notice.
 */
@Component({
  selector: 'app-delivery-note-print',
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
      [title]="t('factory.print.deliveryNote')"
      [docCode]="doc().code"
      [docDate]="doc().deliveryDate"
    >
      @if (doc().deliveryStatus === 'reversed') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.reversed') }}
        </p>
      } @else if (doc().deliveryStatus === 'draft') {
        <!-- Nothing has left the ledger yet. A load despatched on this paper
             would be stock gone with no movement behind it. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notPosted') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party
          [label]="t('factory.print.deliverTo')"
          [party]="doc().partner ?? null"
        />

        <div class="shrink-0 text-end text-[10px]">
          @if (doc().salesOrder) {
            <p>
              {{ t('factory.print.againstOrder') }}:
              <span dir="ltr" class="font-mono font-semibold">
                {{ doc().salesOrder?.code }}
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
          @if (doc().carrier) {
            <p>{{ t('factory.print.carrier') }}: {{ doc().carrier }}</p>
          }
        </div>
      </div>

      @if (doc().deliveryAddress) {
        <p class="mb-3 border border-black/40 px-2 py-1 text-[10px]">
          <span class="opacity-60">{{ t('factory.print.deliveryAddress') }}:</span>
          {{ doc().deliveryAddress }}
        </p>
      }

      @if (doc().netWeight) {
        <p class="mb-2 text-[10px]">
          {{ t('factory.print.net') }}:
          <span class="font-semibold tabular-nums">{{ doc().netWeight | number: '1.0-3' }}</span>
        </p>
      }

      <table class="w-full border-collapse text-[10px]">
        <thead>
          <tr class="border-y border-black bg-black/5">
            <th class="px-1.5 py-1 text-start font-semibold">#</th>
            <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.item') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.quantity') }}</th>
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
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.quantity | number: '1.0-3' }}
                @if (line.item?.baseUomId; as uom) {
                  <span class="opacity-60">{{ uom.name | localized }}</span>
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
          <!-- Their name, printed, above their signature: a scrawl on its own
               names nobody when a load is disputed a month later. -->
          {{ t('factory.print.signatureCustomer') }}
          @if (doc().receivedByName) {
            <span class="block font-medium">{{ doc().receivedByName }}</span>
          }
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class DeliveryNotePrint {
  readonly doc = input.required<DeliveryNoteRow>();
}
