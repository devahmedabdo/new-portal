import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { PurchaseOrderRow } from '../../../modules/purchasing/data-access/purchasing.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * A purchase order — the one document here that is an INSTRUCTION, not a record.
 *
 * Everything else printed in this app describes something that already
 * happened. This one asks for something to happen: it goes to a supplier and it
 * is what they will deliver against and invoice against.
 *
 * That changes two things on the paper:
 *
 * - **The expected date is prominent**, not tucked in with the reference. It is
 *   half of what is being agreed.
 * - **A DRAFT order carries a banner.** Every other document prints a banner
 *   when it is cancelled; this one also warns when it is not yet approved,
 *   because a draft sent to a supplier is an order the factory has not actually
 *   placed and somebody will deliver against it anyway.
 */
@Component({
  selector: 'app-purchase-order-print',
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
      [title]="t('factory.print.purchaseOrder')"
      [docCode]="doc().code"
      [docDate]="doc().orderDate"
    >
      @if (doc().orderStatus === 'cancelled') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.cancelled') }}
        </p>
      } @else if (doc().orderStatus === 'draft') {
        <!-- A draft sent to a supplier is an order the factory has not placed,
             and somebody will deliver against it regardless. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notApproved') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party
          [label]="t('factory.print.supplier')"
          [party]="doc().partner ?? null"
        />

        <div class="shrink-0 text-end text-[10px]">
          @if (doc().expectedDate) {
            <p class="text-[11px] font-semibold">
              {{ t('factory.print.expectedDate') }}:
              <span dir="ltr">{{ doc().expectedDate | date: 'yyyy-MM-dd' }}</span>
            </p>
          }
          @if (doc().warehouse) {
            <p>
              {{ t('factory.print.deliverTo') }}:
              {{ doc().warehouse!.name | localized }}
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
            <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.item') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.quantity') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.unitPrice') }}</th>
            <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.lineTotal') }}</th>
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
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.unitPrice | number: '1.2-2' }}
              </td>
              <td class="px-1.5 py-1 text-end align-top tabular-nums">
                {{ line.quantity * line.unitPrice | number: '1.2-2' }}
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
              {{ doc().totalAmount | number: '1.2-2' }}
            </td>
          </tr>
        </table>
      </div>

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signaturePurchasing') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureApproval') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class PurchaseOrderPrint {
  readonly doc = input.required<PurchaseOrderRow>();
}
