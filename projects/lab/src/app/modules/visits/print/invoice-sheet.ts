import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { MoneyPipe } from '../../../shared/money/money.pipe';
import { InvoiceRow, PaymentRow, isPaymentCancelled } from '../../accounting/data-access/accounting.models';
import { VisitItem, VisitRow, visitPatient } from '../data-access/visits.models';
import { InvoicePaper, invoiceWidth } from './invoice-paper';
import { PrintLab } from './print-lab';

/**
 * The CLIENT's invoice for a visit — what reception hands the patient: the
 * laboratory, the visit and its tests with their prices, the totals as the
 * invoice holds them (discount, tax, insurance, what the patient owes) and the
 * payments taken. On a receipt roll (80 or 58 mm) or a sheet (A5, A4), as THIS
 * computer chose; printed on the printer *This PC → Printing* chose for
 * invoices, when the laboratory's visit settings say so after a new visit is
 * saved, and from the visit's menu at any time.
 *
 * The lines are the visit's tests — the invoice bills one line per test — and
 * every figure below them is the server's: nothing is added up here.
 */
@Component({
  selector: 'app-invoice-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, LocalizedPipe, DatePipe, MoneyPipe],
  template: `
    <ng-container *transloco="let t">
      <article class="inv" [class.inv--roll]="!!width()" [style.width.mm]="width()" data-invoice-sheet>
        <header class="inv__head">
          @if (lab().logo; as logo) {
            <img [src]="logo" alt="" class="inv__logo" />
          }
          <div class="inv__lab">{{ lab().name }}</div>
          @if (lab().address; as address) { <div class="inv__muted">{{ address }}</div> }
          @if (lab().phone; as phone) { <div class="inv__muted" dir="ltr">{{ phone }}</div> }
          @if (lab().taxNumber; as tax) { <div class="inv__muted">{{ t('lis.visitPrint.taxNumber') }}: <span dir="ltr">{{ tax }}</span></div> }
        </header>

        <div class="inv__title">{{ t('lis.visitPrint.invoice.title') }}</div>

        <dl class="inv__facts">
          @if (invoice()?.code; as code) {
            <div><dt>{{ t('lis.invoices.fields.code') }}</dt><dd dir="ltr">{{ code }}</dd></div>
          }
          <div><dt>{{ t('lis.visits.fields.code') }}</dt><dd dir="ltr" data-invoice-visit>{{ visit().code }}</dd></div>
          <div><dt>{{ t('lis.visits.fields.when') }}</dt><dd dir="ltr">{{ visit().createdAt | date: 'yyyy-MM-dd HH:mm' }}</dd></div>
          <div><dt>{{ t('lis.visits.fields.patient') }}</dt><dd data-invoice-patient>{{ patient()?.name }}</dd></div>
          @if (patient()?.code; as code) {
            <div><dt>{{ t('lis.visitPrint.patientCode') }}</dt><dd dir="ltr">{{ code }}</dd></div>
          }
        </dl>

        <table class="inv__lines">
          <thead>
            <tr>
              <th>{{ t('lis.visits.fields.test') }}</th>
              @if (!hidePrices()) {
                <th class="inv__num">{{ t('lis.visits.fields.price') }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (item of items(); track item._id) {
              <tr data-invoice-line>
                <td>{{ item.test.name | localized }}</td>
                @if (!hidePrices()) {
                  <td class="inv__num" data-invoice-line-price>{{ item.price | money }}</td>
                }
              </tr>
            }
          </tbody>
        </table>

        @if (invoice(); as inv) {
          <table class="inv__totals" data-invoice-totals>
            <tbody>
              <tr><th>{{ t('lis.invoices.fields.subtotal') }}</th><td class="inv__num">{{ inv.subtotal | money }}</td></tr>
              @if (inv.discountAmount > 0) {
                <tr><th>{{ t('lis.invoices.fields.discount') }}</th><td class="inv__num">−{{ inv.discountAmount | money }}</td></tr>
              }
              @if ((inv.taxAmount ?? 0) > 0) {
                <tr><th>{{ t('lis.visitPrint.tax') }}</th><td class="inv__num">{{ inv.taxAmount! | money }}</td></tr>
              }
              <tr class="inv__strong"><th>{{ t('lis.invoices.fields.total') }}</th><td class="inv__num">{{ inv.total | money }}</td></tr>
              @if (inv.insuranceCoverage > 0) {
                <tr><th>{{ t('lis.invoices.fields.insuranceCoverage') }}</th><td class="inv__num">−{{ inv.insuranceCoverage | money }}</td></tr>
                <tr class="inv__strong"><th>{{ t('lis.invoices.fields.patientShare') }}</th><td class="inv__num">{{ inv.patientShare | money }}</td></tr>
              }
              <tr><th>{{ t('lis.invoices.fields.paid') }}</th><td class="inv__num" data-invoice-paid>{{ inv.paidAmount | money }}</td></tr>
              <tr class="inv__strong"><th>{{ t('lis.invoices.fields.remaining') }}</th><td class="inv__num" data-invoice-remaining>{{ inv.remainingAmount | money }}</td></tr>
            </tbody>
          </table>
        }

        @if (standing().length) {
          <table class="inv__payments" data-invoice-payments>
            <thead>
              <tr><th colspan="2">{{ t('lis.visitPrint.payments') }}</th></tr>
            </thead>
            <tbody>
              @for (payment of standing(); track payment._id) {
                <tr>
                  <td>
                    {{ t('lis.paymentMethod.' + payment.method) }}
                    @if (payment.collectedAt) { <span class="inv__muted" dir="ltr"> · {{ payment.collectedAt | date: 'dd/MM HH:mm' }}</span> }
                  </td>
                  <td class="inv__num">{{ payment.amount | money }}</td>
                </tr>
              }
            </tbody>
          </table>
        }

        <footer class="inv__foot">
          <div>{{ t('lis.visitPrint.invoice.thanks') }}</div>
          <div class="inv__muted" dir="ltr">{{ printedAt | date: 'yyyy-MM-dd HH:mm' }}</div>
        </footer>
      </article>
    </ng-container>
  `,
  styles: `
    .inv { color: #000; font-size: 10pt; line-height: 1.35; display: grid; gap: 3mm; max-width: 148mm; margin-inline: auto; }
    .inv--roll { font-size: 8.5pt; gap: 2mm; margin-inline: 0; }
    .inv__head { text-align: center; display: grid; justify-items: center; gap: 0.5mm; }
    .inv__logo { max-height: 14mm; max-width: 40mm; object-fit: contain; }
    .inv__lab { font-size: 1.3em; font-weight: 700; }
    .inv__muted { color: #333; font-size: 0.9em; }
    .inv__title { text-align: center; font-weight: 700; font-size: 1.15em; border-block: 0.3mm dashed #000; padding-block: 1mm; }
    .inv__facts { display: grid; gap: 0.5mm; margin: 0; }
    .inv__facts div { display: flex; justify-content: space-between; gap: 2mm; }
    .inv__facts dt { color: #333; }
    .inv__facts dd { margin: 0; font-weight: 600; text-align: end; }
    .inv__lines, .inv__totals, .inv__payments { width: 100%; border-collapse: collapse; }
    .inv__lines th { border-bottom: 0.3mm solid #000; text-align: start; font-weight: 600; padding: 0.8mm 0; }
    .inv__lines td { border-bottom: 0.2mm dotted #777; padding: 0.8mm 0; vertical-align: top; }
    .inv__totals th { text-align: start; font-weight: 400; padding: 0.5mm 0; }
    .inv__totals td { padding: 0.5mm 0; }
    .inv__strong th, .inv__strong td { font-weight: 700; }
    .inv__payments th { text-align: start; font-weight: 600; border-bottom: 0.2mm solid #000; padding: 0.8mm 0; }
    .inv__payments td { padding: 0.5mm 0; }
    .inv__num { text-align: end; white-space: nowrap; padding-inline-start: 2mm; }
    .inv__foot { text-align: center; border-top: 0.3mm dashed #000; padding-top: 1.5mm; display: grid; gap: 0.5mm; }
  `,
})
export class InvoiceSheet {
  readonly visit = input.required<VisitRow>();
  readonly items = input.required<readonly VisitItem[]>();
  readonly invoice = input<InvoiceRow | null>(null);
  readonly payments = input<readonly PaymentRow[]>([]);
  readonly lab = input.required<PrintLab>();
  readonly paper = input<InvoicePaper>('receipt80');
  /**
   * The tests without the price of each — the laboratory's visit settings
   * (`invoiceHidePrices`). The totals below still print.
   */
  readonly hidePrices = input(false);

  protected readonly printedAt = new Date();
  protected readonly patient = computed(() => visitPatient(this.visit()));
  /** A roll's printable width; null on a sheet of paper. */
  protected readonly width = computed(() => invoiceWidth(this.paper()));
  /** A cancelled payment counts for nothing, so it is not printed as one. */
  protected readonly standing = computed(() => this.payments().filter((payment) => !isPaymentCancelled(payment)));
}
