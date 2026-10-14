import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { inject } from '@angular/core';
import { LocalizedPipe } from '@space/core-translate';

import { SalesInvoiceRow } from '../../../modules/receivables/data-access/receivables.models';
import { PrintPartyBlock } from '../party-block';
import { PrintSheet } from '../print-sheet';

/**
 * A customer invoice, as a sheet of paper.
 *
 * ## The tax is shown as the invoice recorded it
 *
 * `taxRate` is the rate **snapshotted when the invoice was written**, not the
 * catalogue's rate for the code it names. On an invoice raised before a rate
 * change the two differ, and the invoice is the one that was billed. Printing
 * the catalogue's current rate would state something this document does not
 * say — to a customer, in writing.
 *
 * The tax line is omitted entirely when there is none, rather than printed as a
 * zero: an untaxed invoice and a zero-rated one are different documents, and
 * only the second has a code to name.
 *
 * ## Cancelled invoices print, and say so
 *
 * A cancelled invoice is still a document somebody may need a copy of — for the
 * file, or to show why it was reversed. It prints with a banner rather than
 * being refused, because refusing teaches people to screenshot instead.
 */
@Component({
  selector: 'app-sales-invoice-print',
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
      [title]="t('factory.print.salesInvoice')"
      [docCode]="doc().code"
      [docDate]="doc().invoiceDate"
    >
      @if (doc().invoiceStatus === 'cancelled') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.cancelled') }}
        </p>
      }
      @if (doc().invoiceStatus === 'draft') {
        <!-- Printing a draft is legitimate — checking one on paper is why. What
             is not legitimate is handing it over as though it were final, and
             the banner is what stops that being invisible. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notPosted') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <app-print-party
          [label]="t('factory.print.billTo')"
          [party]="doc().partner ?? null"
        />

        <div class="shrink-0 text-end text-[10px]">
          @if (doc().dueDate) {
            <p>
              {{ t('factory.print.dueDate') }}:
              <span dir="ltr">{{ doc().dueDate | date: 'yyyy-MM-dd' }}</span>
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
                <!-- The item comes from the DETAIL endpoint. A line printed
                     with no description is the failure this whole feature was
                     built to end, so the fallback is the code, not a dash. -->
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
                {{ line.lineTotal | number: '1.2-2' }}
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

          <!-- Omitted when there is none: an untaxed invoice and a zero-rated
               one are different documents, and only the second has a code. -->
          @if (doc().taxAmount) {
            <tr>
              <td class="py-0.5">
                {{ t('factory.print.tax') }}
                @if (doc().taxRate) {
                  <span dir="ltr" class="opacity-70">({{ doc().taxRate }}%)</span>
                }
              </td>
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

          @if (doc().paidAmount) {
            <tr>
              <td class="py-0.5">{{ t('factory.print.paid') }}</td>
              <td class="py-0.5 text-end tabular-nums">
                {{ doc().paidAmount | number: '1.2-2' }}
              </td>
            </tr>
            <tr class="font-semibold">
              <td class="py-0.5">{{ t('factory.print.remaining') }}</td>
              <td class="py-0.5 text-end tabular-nums">
                {{ remaining() | number: '1.2-2' }}
              </td>
            </tr>
          }
        </table>
      </div>

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureIssuer') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureReceiver') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class SalesInvoicePrint {
  readonly doc = input.required<SalesInvoiceRow>();

  private readonly transloco = inject(TranslocoService);

  /**
   * The currency the figures are in.
   *
   * `currencyCode` absent means the BASE currency — the ordinary case — and it
   * must not be defaulted to a literal, which would print "USD" on an Egyptian
   * invoice the moment somebody changed the books' currency.
   */
  protected readonly currency = computed(
    () => this.doc().currencyCode || this.transloco.translate('factory.print.baseCurrency'),
  );

  protected readonly remaining = computed(() => {
    const doc = this.doc();
    return Math.round(((doc.totalAmount ?? 0) - (doc.paidAmount ?? 0)) * 100) / 100;
  });
}
